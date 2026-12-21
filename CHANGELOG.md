# Changelog

## [1.1.0] - 2026-12-21

- 开箱即用：首选默认歌曲文件不存在时，自动回退到 Windows 自带通知音 `%WINDIR%\Media\Windows Notify System Generic.wav` 并循环播放，新用户无需先放音频或改配置。
- 新增 `fallbackAudioFile` 配置：空 = 自动使用 Windows 系统提示音，`none` = 关闭后备，也可指定自己的后备 WAV。
- PCM16 WAV（包括后备提示音）按 `volume` 缩放临时副本后再播放，因为 MCI `waveaudio` 在 Windows 11 不支持 `setaudio`；WAV 循环改为播放结束后自动重启。
- README 与插件描述把“装完即用”和最少操作步骤放到最前面。

## [1.0.0] - 2026-12-21

- 插件更名为 `dsh-wait-music`（显示名、npm 包名、配置 id、GitHub 仓库名统一），仅通过 GitHub 分发，不需要发布 npm。
- 在 DSH 的 `approval/request` 与 `user-questions/request` 等待期间循环播放用户自备的音频；回答、批准、拒绝、取消或超时后停止。
- 多个并发等待共用一个播放器，最后一个结束才停止；插件重载/卸载或 DSH 退出时清理播放器。
- 默认曲目仍是 Rick Astley《Never Gonna Give You Up》，默认从 `%USERPROFILE%\Music\dsh-wait-music\wait-music.mp3` 读取，可用 `audioFile` 替换成任意音频；仓库不包含录音。
- 发布版默认音量从 0.9 调整为 0.45（原默认值的 50%）。
- 默认诊断日志改到 `%USERPROFILE%\.dsh\logs\dsh-wait-music.log`，源码目录保持干净，方便网页上传 GitHub。
- Windows PowerShell 5.1 + MCI/winmm 播放，循环由 MCI `repeat` 完成。
