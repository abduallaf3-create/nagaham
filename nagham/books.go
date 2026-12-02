package main

import (
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

/* Audiobooks from LibriVox: thousands of free, public-domain books read by volunteers, kept on the Internet Archive.
   Only the LibriVox collection is used, so everything here is free to listen to and to download. */

var iaBase = envOr("NAGHAM_IA", "https://archive.org")

// a field the Archive sends as either "text" or ["text", ...]
type iaText []string

func (t *iaText) UnmarshalJSON(b []byte) error {
	var s string
	if json.Unmarshal(b, &s) == nil {
		*t = iaText{s}
		return nil
	}
	var a []string
	if json.Unmarshal(b, &a) == nil {
		*t = a
		return nil
	}
	var n json.Number
	if json.Unmarshal(b, &n) == nil {
		*t = iaText{n.String()}
	}
	return nil
}
func (t iaText) first() string {
	if len(t) == 0 {
		return ""
	}
	return t[0]
}

type Book struct {
	ID        string     `json:"id"`
	Title     string     `json:"title"`
	Author    string     `json:"author"`
	Cover     string     `json:"cover"`
	Language  string     `json:"language,omitempty"`
	Runtime   string     `json:"runtime,omitempty"`
	Downloads int        `json:"downloads,omitempty"`
	About     string     `json:"about,omitempty"`
	Chapters  []BookCh   `json:"chapters,omitempty"`
	Marks     []BookMark `json:"marks,omitempty"` // one-file books: where each chapter starts
	Mine      bool       `json:"mine,omitempty"`  // kept on this computer
}
type BookMark struct {
	Title string  `json:"title"`
	At    float64 `json:"at"`
}
type BookCh struct {
	ID       string  `json:"id"` // "bk:<identifier>/<file>"
	Title    string  `json:"title"`
	Duration float64 `json:"duration"`
}

var bkSafe = regexp.MustCompile(`[^\p{L}\p{N}' -]+`)
var bkTitleClean = regexp.MustCompile(`(?i)\s*\((?:version \d+ )?(?:dramatic reading|solo|librivox)[^)]*\)\s*$`)

func bookCover(id string) string { return iaBase + "/services/img/" + url.PathEscape(id) }

func cleanBookTitle(s string) string {
	s = strings.TrimSpace(bkTitleClean.ReplaceAllString(s, ""))
	return s
}

// /api/books/list?q=&lang=ar|en|&sort=popular|new&page=1
func booksList(w http.ResponseWriter, r *http.Request) {
	qv := r.URL.Query()
	q := "collection:librivoxaudio AND mediatype:audio"
	if s := strings.TrimSpace(bkSafe.ReplaceAllString(qv.Get("q"), " ")); s != "" {
		q += " AND (title:(" + s + ") OR creator:(" + s + "))"
	}
	switch qv.Get("lang") {
	case "ar":
		q += " AND language:(Arabic OR ara OR arabic)"
	case "en":
		q += " AND language:(English OR eng)"
	}
	order := "downloads desc"
	if qv.Get("sort") == "new" {
		order = "publicdate desc"
	}
	page, _ := strconv.Atoi(qv.Get("page"))
	if page < 1 {
		page = 1
	}
	u := iaBase + "/advancedsearch.php?" + url.Values{
		"q":      {q},
		"fl[]":   {"identifier", "title", "creator", "downloads", "language", "runtime"},
		"sort[]": {order},
		"rows":   {"36"},
		"page":   {strconv.Itoa(page)},
		"output": {"json"},
	}.Encode()
	var res struct {
		Response struct {
			NumFound int `json:"numFound"`
			Docs     []struct {
				ID        string `json:"identifier"`
				Title     iaText `json:"title"`
				Creator   iaText `json:"creator"`
				Downloads int    `json:"downloads"`
				Language  iaText `json:"language"`
				Runtime   iaText `json:"runtime"`
			} `json:"docs"`
		} `json:"response"`
	}
	if err := fetchJSON(u, 6*time.Hour, &res); err != nil {
		http.Error(w, "Couldn't reach the audiobook library: "+err.Error(), 502)
		return
	}
	out := []Book{}
	for _, d := range res.Response.Docs {
		if d.ID == "" {
			continue
		}
		out = append(out, Book{ID: d.ID, Title: cleanBookTitle(html.UnescapeString(d.Title.first())), Author: d.Creator.first(), Cover: bookCover(d.ID),
			Language: d.Language.first(), Runtime: d.Runtime.first(), Downloads: d.Downloads})
	}
	writeJSON(w, map[string]any{"books": out, "total": res.Response.NumFound, "page": page})
}

var bkTags = regexp.MustCompile(`(?s)<[^>]*>`)
var bkLen = regexp.MustCompile(`^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$`)

func iaSeconds(s string) float64 {
	s = strings.TrimSpace(s)
	if f, err := strconv.ParseFloat(s, 64); err == nil {
		return f
	}
	if m := bkLen.FindStringSubmatch(s); m != nil {
		h, _ := strconv.ParseFloat(m[1], 64)
		mi, _ := strconv.ParseFloat(m[2], 64)
		se, _ := strconv.ParseFloat(m[3], 64)
		return h*3600 + mi*60 + se
	}
	return 0
}

// /api/books/book?id=<identifier> → the book with its chapters
func bookInfo(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("id")
	b, err := loadBook(id)
	if err != nil {
		http.Error(w, err.Error(), 404)
		return
	}
	writeJSON(w, b)
}

var bkID = regexp.MustCompile(`^[A-Za-z0-9._-]{3,120}$`)

func loadBook(id string) (Book, error) {
	if mb := myBook(id); mb != nil {
		return mb.view(), nil
	}
	if !bkID.MatchString(id) {
		return Book{}, fmt.Errorf("bad book id")
	}
	var m struct {
		Metadata struct {
			Collection  iaText `json:"collection"`
			Title       iaText `json:"title"`
			Creator     iaText `json:"creator"`
			Description iaText `json:"description"`
			Language    iaText `json:"language"`
			Runtime     iaText `json:"runtime"`
		} `json:"metadata"`
		Files []struct {
			Name   string `json:"name"`
			Format string `json:"format"`
			Title  string `json:"title"`
			Length string `json:"length"`
			Track  string `json:"track"`
		} `json:"files"`
	}
	if err := fetchJSON(iaBase+"/metadata/"+url.PathEscape(id), 12*time.Hour, &m); err != nil {
		return Book{}, fmt.Errorf("couldn't load this book: %v", err)
	}
	lv := false
	for _, c := range m.Metadata.Collection {
		if c == "librivoxaudio" {
			lv = true
		}
	}
	if !lv {
		return Book{}, fmt.Errorf("not a LibriVox book")
	}
	// one set of MP3s: the 64 kbps copy streams fastest; the others if it's missing
	pick := ""
	for _, want := range []string{"64Kbps MP3", "VBR MP3", "128Kbps MP3", "MP3"} {
		for _, f := range m.Files {
			if f.Format == want {
				pick = want
				break
			}
		}
		if pick != "" {
			break
		}
	}
	type fe struct {
		name, title string
		track       int
		dur         float64
	}
	var fs []fe
	for _, f := range m.Files {
		if f.Format != pick || pick == "" {
			continue
		}
		tr, _ := strconv.Atoi(strings.SplitN(f.Track, "/", 2)[0])
		fs = append(fs, fe{f.Name, f.Title, tr, iaSeconds(f.Length)})
	}
	sort.SliceStable(fs, func(i, j int) bool {
		if fs[i].track != fs[j].track && fs[i].track > 0 && fs[j].track > 0 {
			return fs[i].track < fs[j].track
		}
		return fs[i].name < fs[j].name
	})
	b := Book{ID: id, Title: cleanBookTitle(html.UnescapeString(m.Metadata.Title.first())), Author: m.Metadata.Creator.first(), Cover: bookCover(id),
		Language: m.Metadata.Language.first(), Runtime: m.Metadata.Runtime.first()}
	about := html.UnescapeString(bkTags.ReplaceAllString(strings.ReplaceAll(strings.Join(m.Metadata.Description, "\n"), "<br", "\n<br"), ""))
	if len([]rune(about)) > 1200 {
		about = string([]rune(about)[:1200]) + "…"
	}
	b.About = strings.TrimSpace(about)
	for i, f := range fs {
		t := strings.TrimSpace(f.title)
		if t == "" {
			t = fmt.Sprintf("Chapter %d", i+1)
		}
		b.Chapters = append(b.Chapters, BookCh{ID: "bk:" + id + "/" + f.name, Title: t, Duration: f.dur})
	}
	if len(b.Chapters) == 0 {
		return b, fmt.Errorf("this book has no audio to play")
	}
	return b, nil
}

// "bk:<identifier>/<file>" → where the chapter's audio is
func bookChapterURL(ref string) (string, error) {
	id, file, ok := strings.Cut(ref, "/")
	if !ok || !bkID.MatchString(id) || file == "" || strings.Contains(file, "..") {
		return "", fmt.Errorf("bad chapter")
	}
	parts := strings.Split(file, "/")
	for i := range parts {
		parts[i] = url.PathEscape(parts[i])
	}
	return iaBase + "/download/" + url.PathEscape(id) + "/" + strings.Join(parts, "/"), nil
}
