#!/bin/sh
# 测试用的 WebKit 启动壳（test/webkit-smoke.mjs 用，webkit-crash）：Playwright 的 WebKit（pw_run.sh，$CINDER_WEBKIT_BIN）照常起，
# 它和 WebProcess / 网络进程的 stderr 整个写进 $CINDER_WEBKIT_STDERR，开头记 pid，结尾记退出码（128 + n = 被信号 n 杀掉）。
# WebKit 自己的日志由调用方的 WEBKIT_DEBUG / WEBKIT_DEBUG_OUTPUT=stderr 打开（WebProcess 为什么被终止：WebPageProxy::processDidTerminate … reason=…）。
# Playwright 关浏览器时连这个壳一起杀（整个进程组），那种情况下没有结尾那行。和 test/chrome-log.sh 同一个做法
log=${CINDER_WEBKIT_STDERR:-/dev/null}
"$CINDER_WEBKIT_BIN" "$@" 2>>"$log" &
pid=$!
echo "$(date -u +%H:%M:%S.%3NZ) <webkit pid=$pid>" >>"$log"
trap 'kill -TERM $pid 2>/dev/null' TERM INT HUP
wait $pid
rc=$?
while kill -0 $pid 2>/dev/null; do wait $pid; rc=$?; done
echo "$(date -u +%H:%M:%S.%3NZ) <webkit exit rc=$rc>" >>"$log"
exit $rc
