# dsh-wait-music

**装完即用。** 当 DeepSeek Harness 需要你批准权限、回答问题或选择选项时循环播放音乐；在你回答、批准、拒绝、取消或超时后自动停止。

## 三步开始

1. 打开 DSH 的 **Plugins → Add plugin / 添加插件**。
2. 输入 `https://github.com/NamedAristotle/dsh-wait-music`（或 `github:NamedAristotle/dsh-wait-music`）。
3. 点安装并启用即可，**不用先准备音频，也不用改配置**。

## 开箱即用会听到什么

- 如果 `%USERPROFILE%\Music\dsh-wait-music\wait-music.mp3` 已存在（你自备了默认曲目），循环播放 Rick Astley《Never Gonna Give You Up》。
- 如果这个文件不存在，自动回退到 Windows 自带通知音 `%WINDIR%\Media\Windows Notify System Generic.wav` 并循环；装完立刻有声。
- 想听默认原曲：把自备的合法 MP3 放到上面的默认路径即可，无需改配置或重启。
- 想换歌：替换该文件，或按 id `dsh-wait-music` 在 profile 的 `cordis.patch.yml` 中覆盖 `audioFile` / `volume`。`fallbackAudioFile` 可自定义后备 WAV，设为 `none` 可关闭后备。

仓库只含代码和文档，**不附带 MP3、歌词、封面**；默认曲名仅用于说明默认配置对应的歌曲，与艺人及唱片公司无关联。

## 覆盖的等待

- `approval/request`：权限确认。
- `user-questions/request`：模型提问、选项选择、计划审阅等。

## 实现要点

- 以 `prepend: true` 注册两个 Host waterfall 监听器，外层 `await next()`：开始等待时播放，回答/取消/超时后停止。
- 隐藏的 Windows PowerShell 5.1 子进程通过 MCI/winmm 播放：MP3 用 `repeat`；WAV（包括系统后备音）检测到停播后重新开始，并按 `volume` 生成 PCM16 样本缩放后的临时副本再播放，结束后清理。
- 多个并发等待共用一个播放器，最后一个结束才停；重载/卸载与 DSH 退出时清理；子进程环境变量经过筛选，不继承凭据。
- 默认发布版 `volume: 0.45`（旧默认 0.9 的 50%）；诊断日志默认 `%USERPROFILE%\.dsh\logs\dsh-wait-music.log`。
- 仅 Windows 10/11；不覆盖登录、验证码等 DSH 之外的流程；不依赖 Toast 或浏览器通知。许可证 MIT（代码与文档）。
