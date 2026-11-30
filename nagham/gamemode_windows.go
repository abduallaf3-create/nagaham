package main

import (
	"syscall"
	"unsafe"
)

var (
	gmK32         = syscall.NewLazyDLL("kernel32.dll")
	gmSnapshot    = gmK32.NewProc("CreateToolhelp32Snapshot")
	gmFirst       = gmK32.NewProc("Process32FirstW")
	gmNext        = gmK32.NewProc("Process32NextW")
	gmOpen        = gmK32.NewProc("OpenProcess")
	gmQueryName   = gmK32.NewProc("QueryFullProcessImageNameW")
	gmClose       = gmK32.NewProc("CloseHandle")
	gmShell       = syscall.NewLazyDLL("shell32.dll")
	gmNotifyState = gmShell.NewProc("SHQueryUserNotificationState")
)

type gmProcEntry struct {
	Size            uint32
	Usage           uint32
	ProcessID       uint32
	DefaultHeapID   uintptr
	ModuleID        uint32
	Threads         uint32
	ParentProcessID uint32
	PriClassBase    int32
	Flags           uint32
	ExeFile         [260]uint16
}

// runningExes: the full path of every program running now (the ones Windows lets us see)
func runningExes() []string {
	snap, _, _ := gmSnapshot.Call(2, 0) // TH32CS_SNAPPROCESS
	if snap == 0 || snap == ^uintptr(0) {
		return nil
	}
	defer gmClose.Call(snap)
	var out []string
	var e gmProcEntry
	e.Size = uint32(unsafe.Sizeof(e))
	for ok, _, _ := gmFirst.Call(snap, uintptr(unsafe.Pointer(&e))); ok != 0; ok, _, _ = gmNext.Call(snap, uintptr(unsafe.Pointer(&e))) {
		if e.ProcessID <= 4 {
			continue
		}
		path := syscall.UTF16ToString(e.ExeFile[:])
		if h, _, _ := gmOpen.Call(0x1000, 0, uintptr(e.ProcessID)); h != 0 { // PROCESS_QUERY_LIMITED_INFORMATION
			var buf [1024]uint16
			n := uint32(len(buf))
			if r, _, _ := gmQueryName.Call(h, 0, uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&n))); r != 0 {
				path = syscall.UTF16ToString(buf[:n])
			}
			gmClose.Call(h)
		}
		out = append(out, path)
	}
	return out
}

// fullscreenGame: Windows says a full-screen Direct3D program (a game) is in front
func fullscreenGame() bool {
	var st int32
	if r, _, _ := gmNotifyState.Call(uintptr(unsafe.Pointer(&st))); r != 0 {
		return false
	}
	return st == 3 // QUNS_RUNNING_D3D_FULL_SCREEN
}
