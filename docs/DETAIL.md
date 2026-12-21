# dsh-wait-music

当 DeepSeek Harness 需要人工介入时，循环播放你的本地音乐；在你回答、批准、拒绝或取消后自动停止。

- 插件名 / 包名 / GitHub 仓库名：`dsh-wait-music`
- 平台：Windows 10/11
- 安装：在 DSH **添加插件** 中输入 `https://github.com/NamedAristotle/dsh-wait-music` 或 `github:NamedAristotle/dsh-wait-music`
- 许可证：MIT（仅代码与文档）

## 首次使用：默认音乐与替换

默认曲目是 Rick Astley《Never Gonna Give You Up》。本仓库不附带歌曲录音，请自备一份合法获得的音频放到：

```text
%USERPROFILE%\Music\dsh-wait-music\wait-music.mp3
```

也可以换成任意自己的音乐：覆盖这个文件，或在 profile 的 `cordis.patch.yml` 中按 id `dsh-wait-music` 覆盖 `config.audioFile`、`volume` 或 `enabled`。

```yaml
- id: dsh-wait-music
  config:
    enabled: true
    audioFile: 'D:\Music\my-alert.mp3'
    volume: 0.45
```

## 覆盖的等待

- `approval/request`：需要权限或确认的工具请求。
- `user-questions/request`：模型提问、选项选择、计划审阅等。

## 实现要点

插件以 `prepend: true` 注册两个 Host waterfall 监听器，在外层 `await next()`；因此能准确知道“开始等待”和“等待结束”两个时刻。播放由隐藏的 Windows PowerShell 5.1 子进程通过系统 MCI/winmm 完成，循环用 MCI 的 `repeat`，停止用 stop 文件 + 兜底结束进程。多个并发等待共用一个播放器，最后一个等待结束后才停。进程还有父进程存活看门狗，避免 DSH 意外退出后音乐停不下来。

诊断日志默认在 `%USERPROFILE%\.dsh\logs\dsh-wait-music.log`，可用 `logFile` 覆盖。

## 已知边界

仅 Windows；不覆盖登录 / 验证码等 DSH 之外的流程。普通回合结束不播放这首歌。Windows Toast 通道在本机不可用（`0x80073D54`，无包身份），所以本插件不依赖 Toast。仓库只分发插件代码和文档，不含音频文件、歌词或封面；默认曲名仅用于说明默认曲目，本项目与艺人及唱片公司无关联。
