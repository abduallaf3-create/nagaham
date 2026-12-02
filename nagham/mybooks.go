package main

import (
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

/* My books: audiobooks kept on this computer — LibriVox books you downloaded, and book folders of your own.
   They play from the disk (no internet needed) and keep their place like every book. */

type MyBook struct {
	Book
	Dir    string    `json:"dir"`              // the folder with the audio
	Files  []string  `json:"files"`            // one file per chapter, in order
	Starts []float64 `json:"starts,omitempty"` // a one-file book (m4b): where each chapter starts
	Local  bool      `json:"local"`            // your own folder (Nagham never deletes it)
	Added  int64     `json:"added"`
}

var (
	mbMu    sync.Mutex
	mbBooks map[string]*MyBook
	mbDL    = map[string]*bookDL{}
)

type bookDL struct {
	Done  int    `json:"done"`
	Total int    `json:"total"`
	Err   string `json:"err,omitempty"`
	Ok    bool   `json:"ok,omitempty"`
}

func mbDir() string   { return filepath.Join(dataDir, "Books") }
func mbStore() string { return filepath.Join(mbDir(), "mybooks.json") }

func mbLoad() {
	if mbBooks != nil {
		return
	}
	mbBooks = map[string]*MyBook{}
	if b, err := os.ReadFile(mbStore()); err == nil {
		json.Unmarshal(b, &mbBooks)
	}
}
func mbSave() {
	os.MkdirAll(mbDir(), 0o755)
	b, _ := json.MarshalIndent(mbBooks, "", " ")
	tmp := mbStore() + ".tmp"
	if os.WriteFile(tmp, b, 0o644) == nil {
		os.Rename(tmp, mbStore())
	}
}

// a book kept on this computer (nil if it isn't)
func myBook(id string) *MyBook {
	mbMu.Lock()
	defer mbMu.Unlock()
	mbLoad()
	return mbBooks[id]
}

// the file behind a chapter id "bk:<book>/<file>" when the book is on this computer
func myBookFile(ref string) string {
	id, file, ok := strings.Cut(ref, "/")
	if !ok {
		return ""
	}
	b := myBook(id)
	if b == nil {
		return ""
	}
	for _, f := range b.Files {
		if f == file {
			p := filepath.Join(b.Dir, filepath.FromSlash(f))
			if _, err := os.Stat(p); err == nil {
				return p
			}
		}
	}
	return ""
}

func (b *MyBook) view() Book {
	out := b.Book
	out.Mine = true
	if strings.HasPrefix(b.ID, "my-") {
		out.Cover = "/api/books/cover?id=" + b.ID
	} else if fileExists(filepath.Join(b.Dir, "cover.jpg")) {
		out.Cover = "/api/books/cover?id=" + b.ID
	}
	if len(b.Starts) > 0 && len(b.Files) == 1 { // one file, chapters inside it: one track, chapters are places in it
		total := 0.0
		out.Marks = nil
		for _, c := range b.Book.Chapters {
			out.Marks = append(out.Marks, BookMark{Title: c.Title, At: total})
			total += c.Duration
		}
		for i := range out.Marks {
			if i < len(b.Starts) {
				out.Marks[i].At = b.Starts[i]
			}
		}
		out.Chapters = []BookCh{{ID: "bk:" + b.ID + "/" + b.Files[0], Title: b.Title, Duration: total}}
		return out
	}
	out.Chapters = nil
	for i, f := range b.Files {
		t, d := "", 0.0
		if i < len(b.Book.Chapters) {
			t, d = b.Book.Chapters[i].Title, b.Book.Chapters[i].Duration
		}
		out.Chapters = append(out.Chapters, BookCh{ID: "bk:" + b.ID + "/" + f, Title: t, Duration: d})
	}
	return out
}

// GET /api/books/mine → the books on this computer
func myBooksList(w http.ResponseWriter, r *http.Request) {
	mbMu.Lock()
	mbLoad()
	out := []Book{}
	ids := make([]string, 0, len(mbBooks))
	for id := range mbBooks {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool { return mbBooks[ids[i]].Added > mbBooks[ids[j]].Added })
	for _, id := range ids {
		v := mbBooks[id].view()
		v.About = ""
		v.Chapters = nil
		out = append(out, v)
	}
	dl := map[string]*bookDL{}
	for k, v := range mbDL {
		c := *v
		dl[k] = &c
	}
	mbMu.Unlock()
	writeJSON(w, map[string]any{"books": out, "downloads": dl})
}

/* ---------- downloading a LibriVox book */

// POST /api/books/download?id=
func myBookDownload(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("id")
	b, err := loadBook(id)
	if err != nil {
		http.Error(w, err.Error(), 400)
		return
	}
	mbMu.Lock()
	if d := mbDL[id]; d != nil && !d.Ok && d.Err == "" {
		mbMu.Unlock()
		writeJSON(w, map[string]any{"ok": true, "already": true})
		return
	}
	mbDL[id] = &bookDL{Total: len(b.Chapters)}
	mbMu.Unlock()
	go bookDownload(b)
	writeJSON(w, map[string]any{"ok": true})
}

func bookDownload(b Book) {
	dir := filepath.Join(mbDir(), b.ID)
	os.MkdirAll(dir, 0o755)
	set := func(f func(d *bookDL)) { mbMu.Lock(); f(mbDL[b.ID]); mbMu.Unlock() }
	var files []string
	for i, ch := range b.Chapters {
		ref := strings.TrimPrefix(ch.ID, "bk:")
		_, file, _ := strings.Cut(ref, "/")
		dst := filepath.Join(dir, filepath.FromSlash(file))
		files = append(files, file)
		if st, err := os.Stat(dst); err == nil && st.Size() > 0 {
			set(func(d *bookDL) { d.Done = i + 1 })
			continue
		}
		u, err := bookChapterURL(ref)
		if err == nil {
			err = bookFetch(u, dst)
		}
		if err != nil {
			log.Printf("books: %s chapter %d: %v", b.ID, i+1, err)
			set(func(d *bookDL) { d.Err = fmt.Sprintf("Chapter %d didn't download: %v", i+1, err) })
			return
		}
		set(func(d *bookDL) { d.Done = i + 1 })
	}
	bookFetch(b.Cover, filepath.Join(dir, "cover.jpg"))
	mb := &MyBook{Book: b, Dir: dir, Files: files, Added: time.Now().Unix()}
	mbMu.Lock()
	mbLoad()
	mbBooks[b.ID] = mb
	mbSave()
	mbDL[b.ID].Ok = true
	mbMu.Unlock()
	log.Printf("books: %s downloaded (%d chapters)", b.ID, len(files))
}

func bookFetch(u, dst string) error {
	req, _ := http.NewRequest("GET", u, nil)
	req.Header.Set("User-Agent", "Nagham")
	c := &http.Client{Timeout: 20 * time.Minute}
	resp, err := c.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	os.MkdirAll(filepath.Dir(dst), 0o755)
	tmp := dst + ".part"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	_, err = io.Copy(f, resp.Body)
	f.Close()
	if err != nil {
		os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, dst)
}

/* ---------- adding your own book folder */

var mbAudio = regexp.MustCompile(`(?i)\.(mp3|m4b|m4a|aac|ogg|opus|flac|wav)$`)
var mbNum = regexp.MustCompile(`\d+`)

// natural order: "Chapter 2" before "Chapter 10"
func natLess(a, b string) bool {
	pa, pb := mbNum.FindAllStringIndex(a, -1), mbNum.FindAllStringIndex(b, -1)
	if len(pa) > 0 && len(pb) > 0 && a[:pa[0][0]] == b[:pb[0][0]] {
		na, _ := strconv.Atoi(a[pa[0][0]:pa[0][1]])
		nb, _ := strconv.Atoi(b[pb[0][0]:pb[0][1]])
		if na != nb {
			return na < nb
		}
	}
	return strings.ToLower(a) < strings.ToLower(b)
}

func ffprobeBin() string {
	if p := dlToolPath("ffprobe"); fileExists(p) {
		return p
	}
	if p, err := exec.LookPath("ffprobe"); err == nil {
		return p
	}
	return ""
}

type probeOut struct {
	Format struct {
		Duration string            `json:"duration"`
		Tags     map[string]string `json:"tags"`
	} `json:"format"`
	Chapters []struct {
		Start string            `json:"start_time"`
		End   string            `json:"end_time"`
		Tags  map[string]string `json:"tags"`
	} `json:"chapters"`
}

func probe(p string) (probeOut, bool) {
	var o probeOut
	bin := ffprobeBin()
	if bin == "" {
		return o, false
	}
	out, err := hidden(exec.Command(bin, "-v", "quiet", "-print_format", "json", "-show_format", "-show_chapters", p)).Output()
	if err != nil {
		return o, false
	}
	return o, json.Unmarshal(out, &o) == nil
}
func tag(m map[string]string, keys ...string) string {
	for _, k := range keys {
		for kk, v := range m {
			if strings.EqualFold(kk, k) && strings.TrimSpace(v) != "" {
				return strings.TrimSpace(v)
			}
		}
	}
	return ""
}

// POST /api/books/add → opens a folder picker; the chosen folder becomes a book
func myBookAdd(w http.ResponseWriter, r *http.Request) {
	dir := r.URL.Query().Get("dir")
	if dir == "" {
		p, err := pickFolder()
		if err != nil {
			http.Error(w, "No folder chosen", 400)
			return
		}
		dir = p
	}
	b, err := bookFromFolder(dir)
	if err != nil {
		http.Error(w, err.Error(), 400)
		return
	}
	mbMu.Lock()
	mbLoad()
	mbBooks[b.ID] = b
	mbSave()
	mbMu.Unlock()
	writeJSON(w, map[string]any{"ok": true, "id": b.ID, "title": b.Title})
}

func bookFromFolder(dir string) (*MyBook, error) {
	var files []string
	filepath.WalkDir(dir, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !mbAudio.MatchString(d.Name()) {
			return nil
		}
		rel, _ := filepath.Rel(dir, p)
		files = append(files, filepath.ToSlash(rel))
		return nil
	})
	if len(files) == 0 {
		return nil, fmt.Errorf("no audio files in that folder")
	}
	if len(files) > 2000 {
		return nil, fmt.Errorf("that folder has too many files — choose the folder of one book")
	}
	sort.Slice(files, func(i, j int) bool { return natLess(files[i], files[j]) })
	h := sha1.Sum([]byte(strings.ToLower(dir)))
	b := &MyBook{Dir: dir, Files: files, Local: true, Added: time.Now().Unix()}
	b.ID = "my-" + hex.EncodeToString(h[:6])
	b.Title = filepath.Base(dir)
	b.Cover = "/api/books/cover?id=" + b.ID
	for i, f := range files {
		title := strings.TrimSuffix(filepath.Base(f), filepath.Ext(f))
		dur := 0.0
		if pr, ok := probe(filepath.Join(dir, filepath.FromSlash(f))); ok {
			dur, _ = strconv.ParseFloat(pr.Format.Duration, 64)
			if t := tag(pr.Format.Tags, "title"); t != "" && len(files) > 1 {
				title = t
			}
			if i == 0 {
				if a := tag(pr.Format.Tags, "artist", "album_artist", "composer"); a != "" {
					b.Author = a
				}
				if al := tag(pr.Format.Tags, "album"); al != "" {
					b.Title = al
				}
				// one file with its chapters inside (m4b)
				if len(files) == 1 && len(pr.Chapters) > 1 {
					for k, c := range pr.Chapters {
						st, _ := strconv.ParseFloat(c.Start, 64)
						en, _ := strconv.ParseFloat(c.End, 64)
						ct := tag(c.Tags, "title")
						if ct == "" {
							ct = fmt.Sprintf("Chapter %d", k+1)
						}
						b.Starts = append(b.Starts, st)
						b.Book.Chapters = append(b.Book.Chapters, BookCh{Title: ct, Duration: en - st})
					}
					if t := tag(pr.Format.Tags, "title"); t != "" && b.Title == filepath.Base(dir) {
						b.Title = t
					}
					continue
				}
			}
		}
		b.Book.Chapters = append(b.Book.Chapters, BookCh{Title: title, Duration: dur})
	}
	return b, nil
}

// GET /api/books/cover?id= → a picture for a book of your own (a cover image in its folder, or the one inside the audio)
func myBookCover(w http.ResponseWriter, r *http.Request) {
	b := myBook(r.URL.Query().Get("id"))
	if b == nil {
		http.NotFound(w, r)
		return
	}
	for _, n := range []string{"cover.jpg", "cover.png", "folder.jpg", "folder.png", "front.jpg", "Cover.jpg", "Folder.jpg"} {
		if p := filepath.Join(b.Dir, n); fileExists(p) {
			http.ServeFile(w, r, p)
			return
		}
	}
	if bin := strings.Replace(ffprobeBin(), "ffprobe", "ffmpeg", 1); bin != "" && fileExists(bin) && len(b.Files) > 0 {
		out, err := hidden(exec.Command(bin, "-v", "quiet", "-i", filepath.Join(b.Dir, filepath.FromSlash(b.Files[0])), "-an", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "mjpeg", "-")).Output()
		if err == nil && len(out) > 100 {
			w.Header().Set("Content-Type", "image/jpeg")
			w.Header().Set("Cache-Control", "max-age=86400")
			w.Write(out)
			return
		}
	}
	http.NotFound(w, r)
}

// POST /api/books/remove?id= → takes a book off this computer (your own folders are only forgotten, never deleted)
func myBookRemove(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("id")
	mbMu.Lock()
	mbLoad()
	b := mbBooks[id]
	delete(mbBooks, id)
	delete(mbDL, id)
	mbSave()
	mbMu.Unlock()
	if b != nil && !b.Local && bkID.MatchString(id) && filepath.Dir(b.Dir) == mbDir() {
		os.RemoveAll(b.Dir)
	}
	writeJSON(w, map[string]any{"ok": true})
}

func fileExists(p string) bool { st, err := os.Stat(p); return err == nil && !st.IsDir() }
