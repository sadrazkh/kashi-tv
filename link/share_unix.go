//go:build unix

package main

import "syscall"

// share lets others on this machine listen at the same port.
func share(fd int) error {
	if err := syscall.SetsockoptInt(fd, syscall.SOL_SOCKET, syscall.SO_REUSEADDR, 1); err != nil {
		return err
	}
	_ = syscall.SetsockoptInt(fd, syscall.SOL_SOCKET, soReusePort, 1)
	return nil
}
