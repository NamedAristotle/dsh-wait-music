# dsh-wait-music

**装完即用。** 一个 DeepSeek Harness（DSH）Windows 插件：当 DSH 需要你**批准权限、回答问题或选择选项**时循环播放音乐，处理完自动停止。

## 三步开始

1. 打开 DSH 的 **Plugins → Add plugin / 添加插件**。
2. 在输入框粘贴 GitHub 地址：

   ```text
   https://github.com/NamedAristotle/dsh-wait-music
   ```

   （也可以填简写 `github:NamedAristotle/dsh-wait-music`。）
3. 点 **安装**，等待完成并启用即可。**不用先放音频，也不用改配置。**

## 开箱即用会听到什么

- **放了默认歌曲**：循环播放 Rick Astley《Never Gonna Give You Up》（默认曲目）。
- **没放歌曲（全新安装）**：自动改用 Windows 自带的系统提示音循环，所以装完立即有声音。不会静音，也不需要先做任何设置。
- **想听原曲**：把自备的合法音频放到下面这个路径即可，**无需改配置、无需重启 DSH**：

  ```text
  %USERPROFILE%\Music\dsh-wait-music\wait-music.mp3
  ```

- **想换成别的歌**：替换上面那个文件，或者在 profile 的 `cordis.patch.yml` 中按 id `dsh-wait-music` 覆盖 `audioFile`。想换后备提示音可设置 `fallbackAudioFile`（设为 `none` 可关闭后备）。

## 触发与停止

- **权限确认** `approval/request`：工具申请批准时播放。
- **回答问题 / 选项选择** `user-questions/request`：`ask_user_question`、plan review 等等待时播放。
- 你回答、批准、拒绝、取消，或请求超时/中止后**自动停止**；普通对话完成不会播放。多个等待同时存在时，最后一个处理完才停。

## 配置（一般不用改）

配置在 [cordis.patch.yml](./cordis.patch.yml)，可在 profile 的 `cordis.patch.yml` 按 id `dsh-wait-music` 覆盖。

| 键 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `true` | 总开关 |
| `audioFile` | `%USERPROFILE%\Music\dsh-wait-music\wait-music.mp3` | 首选音乐；默认曲目是 Rick Astley《Never Gonna Give You Up》，可替换 |
| `fallbackAudioFile` | 空（自动） | `audioFile` 不存在时使用。空 = 自动选 Windows 内置通知 WAV；`none` = 关闭后备；也可填自定义 WAV 绝对路径 |
| `volume` | `0.45` | 0–1，发布版默认为旧默认 `0.9` 的 50%；MP3 用 MCI 音量，PCM16 WAV 会按该比例缩放样本 |
| `stopGraceMs` | `1500` | 等待播放器优雅退出的时间，超时则结束进程 |
| `logFile` | `%USERPROFILE%\.dsh\logs\dsh-wait-music.log` | 诊断日志 |

## 实现与说明

- 通过 DSH Host 的两个 waterfall 以 `prepend: true` 包住 `next()`：进入等待开始播放，回答/取消后 `next()` 结束并停止。
- 隐藏的 Windows PowerShell 5.1 子进程用系统自带 MCI/winmm 播放：MP3 用 `repeat` 循环；后备 WAV 检测播放结束后重新开始，并按 `volume` 生成临时缩放副本再播放。
- 多个并发等待共用一个播放器；插件重载/卸载、DSH 退出时自动停止并清理临时文件。子进程环境变量经过过滤，不继承 KEY / SECRET / TOKEN / PASSWORD / CREDENTIAL。
- 不使用 Windows Toast API（在 Windows 11 26H2 无包身份进程报 `0x80073D54`）；不依赖浏览器自动播放。

## 诊断

日志默认在 `%USERPROFILE%\.dsh\logs\dsh-wait-music.log`。正常会看到 `wait-start`、`player-started`、`player-stdout PLAYING`、`wait-end`、`player-exited ... code=0`。使用后备提示音时会有 `using fallback:` 和 `fallback=true`，WAV 音量缩放成功时还有 `volume-scaled-wav=true`。

## 版权与范围

- 仓库**只包含代码和文档**，不包含 MP3、歌词、封面或艺人标识。默认曲名只用于说明默认配置对应的歌曲，本项目与艺人及唱片公司无关联。
- 想公开再分发录音请自行确认授权；普通使用者只需把自备音频放到默认路径。请使用你有合法使用权的音频。
- 仅 Windows 10/11；只覆盖 DSH Host 的审批与用户问题等待，不拦截登录、验证码等系统外流程。
- 许可证：MIT（代码与文档）。

维护者更新流程见 [GITHUB_UPLOAD.md](./GITHUB_UPLOAD.md)。
