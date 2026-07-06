//go:build windows
// +build windows

package main

import (
	"fmt"
	"os"
	"os/exec"
	"runtime"
)

func main() {
	exePath, err := os.Executable()
	if err != nil {
		exePath = "obs-transition-server.exe"
	}

	// 确定服务器可执行文件路径
	// 在 Windows 上，服务器通常位于同一目录下
	cmd := exec.Command("cmd", "/c", "start", "http://localhost:8090/webui")

	fmt.Println("正在启动 OBS 过渡 GUI...")
	fmt.Println("正在打开 WebUI，地址 http://localhost:8090/webui")
	fmt.Printf("平台: %s/%s\n", runtime.GOOS, runtime.GOARCH)

	if err := cmd.Run(); err != nil {
		fmt.Fprintf(os.Stderr, "打开浏览器失败: %v\n", err)
		fmt.Println("请手动打开: http://localhost:8090/webui")
	}

	// 保持进程存活
	fmt.Println("GUI 启动器正在运行。按 Ctrl+C 退出。")
	select {}
}
