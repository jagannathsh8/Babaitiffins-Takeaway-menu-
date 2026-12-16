//go:build !windows

package main

func keyScanLoop()       {}
func keyScanState() bool { return false }
func wakeKeyScan()       {}
