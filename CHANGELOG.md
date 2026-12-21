# Changelog

## [1.0.0] - 2026-12-21

- 插件更名为 `dsh-wait-music`（显示名、npm 包名、配置 id、GitHub 仓库名统一），仅通过 GitHub 分发，不需要发布 npm。
- 在 DSH 的 `approval/request` 与 `user-questions/request` 等待期间循环播放用户自备的音频；回答、批准、拒绝、取消或超时后停止。
- 多个并发等待共用一个播放器，最后一个结束才停止；插件重载/卸载或 DSH 退出时清理播放器。
- 默认曲目仍是 Rick Astley《Never Gonna Give You Up》，默认从 `%USERPROFILE%\Music\dsh-wait-music\wait-music.mp3` 读取，可用 `audioFile` 替换成任意音频；仓库不包含录音。
- 发布版默认音量从 0.9 调整为 0.45（原默认值的 50%）。
- 默认诊断日志改到 `%USERPROFILE%\.dsh\logs\dsh-wait-music.log`，源码目录保持干净，方便网页上传 GitHub。
- Windows PowerShell 5.1 + MCI/winmm 播放，循环由 MCI `repeat` 完成。
