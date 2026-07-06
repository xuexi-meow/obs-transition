package main

import (
	"flag"
	"fmt"
	"obs-transition/server"
	"os"
	"os/signal"
	"runtime"
	"syscall"
)

func main() {
	port := flag.Int("port", 8090, "HTTP 服务器端口")
	flag.Parse()

	addr := fmt.Sprintf(":%d", *port)
	srv := server.New(addr)

	go func() {
		sigCh := make(chan os.Signal, 1)
		signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
		<-sigCh
		fmt.Println("\n正在关闭...")
		srv.Close()
		os.Exit(0)
	}()

	fmt.Printf("OBS 过渡服务器正在启动...\n")
	fmt.Printf("  OBS 视图:   http://localhost%s/obs\n", addr)
	fmt.Printf("  控制界面:   http://localhost%s/webui\n", addr)
	fmt.Printf("  平台:       %s/%s\n", runtime.GOOS, runtime.GOARCH)

	if err := srv.ListenAndServe(); err != nil {
		fmt.Fprintf(os.Stderr, "服务器错误: %v\n", err)
		os.Exit(1)
	}
}
