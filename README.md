# dsh-wait-music

**等待时自动播放音乐** —— 一个 DeepSeek Harness（DSH）的 Windows Host 插件：当 DSH 需要你批准权限、回答问题或选择选项时循环播放一段本地音乐；在你批准、回答、拒绝或取消后自动停止。

- **GitHub 仓库 / npm 包名 / 插件显示名**：`dsh-wait-music`
- **默认曲目**：Rick Astley《Never Gonna Give You Up》
- **音频可自行替换**：换文件或改 `audioFile` 即可
- **平台**：Windows 10/11
- **许可证**：MIT（只覆盖插件代码和文档，不包含音频）

> 本仓库不包含歌曲录音、歌词、封面或艺人标识。默认曲名只用于说明默认配置对应的歌曲；本项目与艺人及唱片公司无关联，也未获其背书。请使用你有合法使用权的音频；若要公开分发录音，请自行确认授权。

## 安装后先准备音频

默认曲目是 Rick Astley《Never Gonna Give You Up》，但仓库**不附带 MP3**。请自备一份合法获得的音频，放到默认路径：

```text
%USERPROFILE%\Music\dsh-wait-music\wait-music.mp3
```

插件默认就从这个路径播放，因此无需在配置里写用户名。维护者本机已经放好了这首歌的一份副本，其他使用者需自备音频。

**换成别的音乐**：把上面路径里的文件替换成你的音频（保持文件名 `wait-music.mp3`），或者在 profile 的 `cordis.patch.yml` 中按 id `dsh-wait-music` 覆盖 `audioFile`：

```yaml
- id: dsh-wait-music
  config:
    enabled: true
    audioFile: 'D:\Music\my-alert.mp3'
    volume: 0.45
```

## 在 DSH 中添加插件（GitHub）

本仓库已经发布在 GitHub，无需安装 npm 包。打开 DSH 的 **Plugins → Add plugin / 添加插件**，在输入框中填以下任一种：

```text
https://github.com/NamedAristotle/dsh-wait-music
```

```text
github:NamedAristotle/dsh-wait-music
```

安装源保持默认即可；点“安装”后等待从 GitHub 拉取完成并启用。

命令行等价写法：

```powershell
dsh plugin --profile desktop add github:NamedAristotle/dsh-wait-music
```

仅在本地复用时，也可以直接在添加插件输入框里填本目录的绝对路径。

## 仓库与更新

- GitHub 仓库：<https://github.com/NamedAristotle/dsh-wait-music>
- 维护者更新或网页端上传说明见 [GITHUB_UPLOAD.md](./GITHUB_UPLOAD.md)。
- **不要把 `activity.log`、任何 MP3 或其它音频文件上传到仓库**；诊断日志现在写到用户目录，不在源码目录内。

## 触发时机

- **权限确认**：`approval/request`，例如工具申请沙箱提权、执行需要批准的操作。
- **回答问题 / 选择选项**：`user-questions/request`，包括 `ask_user_question` 和 plan review 等带选项的等待。

普通的一轮对话完成不会启动这首音乐；原有的任务结束提示音不受影响。

## 行为

- 首个等待请求出现时，启动一个隐藏的 Windows PowerShell 5.1 子进程，用系统自带的 MCI/winmm 播放音频，并以 `play … repeat` 循环。
- 插件以 `prepend: true` 包在 `approval/request` 和 `user-questions/request` 两个 waterfall 的外层：先开始播放，再 `await next()`；用户回答、拒绝、取消、请求超时或被中止后，`next()` 结束，随即停止播放。
- 同一时刻有多个等待请求时共用一个播放器；只有最后一个请求也结束后才停止。
- 停止时先写 stop 文件让播放器自己 `stop` + `close` 音频设备；宽限期内未退出才结束子进程。插件卸载 / 重载也会停止。
- 播放器每 250 ms 检查 DSH 宿主进程是否还在；DSH 意外退出时不会留下停不下来的孤儿进程。
- 子进程只继承经过过滤的环境变量，不会继承名称含 KEY / SECRET / TOKEN / PASSWORD / CREDENTIAL 的凭据。

## 配置

配置在安装 bundle 的 patch 中（本包的 [cordis.patch.yml](./cordis.patch.yml)），其他插件或 profile patch 可按 id `dsh-wait-music` 覆盖。

| 键 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `true` | 总开关 |
| `audioFile` | `%USERPROFILE%\Music\dsh-wait-music\wait-music.mp3` | 要循环播放的音频；默认曲目是 Rick Astley《Never Gonna Give You Up》，可自行替换 |
| `volume` | `0.45` | 0–1；发布版默认为此前 `0.9` 的 50%。通过 MCI `setaudio` 尽力设置（设备不支持时保持系统音量） |
| `stopGraceMs` | `1500` | 等待播放器优雅退出的时间，超时则结束进程 |
| `logFile` | `%USERPROFILE%\.dsh\logs\dsh-wait-music.log` | 可选诊断日志路径 |

## 为什么不用 Toast

在 Windows 11 26H2 上，`ToastNotificationManager.CreateToastNotifier(...)` 对没有包身份的进程直接报 `0x80073D54`。因此这里不依赖 Toast 或浏览器 `Notification`，改用本机系统音频设备；即使 DSH 窗口在后台或最小化也能听见。

## 诊断

默认日志 `%USERPROFILE%\.dsh\logs\dsh-wait-music.log` 记录每次 `wait-start`、`wait-end`、播放器启动/退出。正常一次等待后应看到类似：

```text
wait-start #1 question:1 pending=1
player-started ... reason=wait-start ...
player-stdout PLAYING
wait-end #1 question:1 pending=0
stopping player ... reason=wait-end ...
player-exited ... code=0 ...
```

如果日志里只有 `wait-start` 而没有 `player-started`，多半是 `audioFile` 路径不存在；如果有 `player-stderr` 会带出 MCI 的错误原因。

## 限制

- 仅 Windows（Windows PowerShell 5.1 + `winmm.dll` MCI 音频解码）。
- 只覆盖 DSH Host 的审批 waterfall 和用户问题 waterfall；它不拦截登录、验证码等系统外或账号流程。
- 以通知为目的，没有做播放列表、暂停或热键；用户回应（或请求取消）即停。
- 仓库只分发插件代码和文档，不含 MP3 等音频文件。
