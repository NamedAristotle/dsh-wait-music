# GitHub 仓库与后续更新

`dsh-wait-music` 已经发布到公开仓库：

**<https://github.com/NamedAristotle/dsh-wait-music>**

无需发布到 npm。DSH 的“添加插件”支持直接填 GitHub 仓库地址。

## 在 DSH 中安装

打开 DSH 的 **Plugins → Add plugin / 添加插件**，在输入框中填：

```text
https://github.com/NamedAristotle/dsh-wait-music
```

或使用 GitHub 简写：

```text
github:NamedAristotle/dsh-wait-music
```

安装源保持默认即可，点击“安装”后等待从 GitHub 拉取完成并启用。命令行等价写法：

```powershell
dsh plugin --profile desktop add github:NamedAristotle/dsh-wait-music
```

安装后即可使用：如果下面这个默认路径里没有文件，插件会自动回退到 Windows 自带提示音，不需要先做任何配置。想听默认曲目 Rick Astley《Never Gonna Give You Up》，把自备的合法音频放到：

```text
%USERPROFILE%\Music\dsh-wait-music\wait-music.mp3
```

或者换成任意自己的音乐：替换该文件，或在 profile 的 `cordis.patch.yml` 中按 id `dsh-wait-music` 覆盖 `audioFile`。仓库不包含 MP3、歌词或封面。

## 后续在 GitHub 网页端更新

1. 打开 <https://github.com/NamedAristotle/dsh-wait-music> 并登录拥有该仓库的 GitHub 账号。
2. 在仓库主页点击 **Add file → Upload files**；修改已有文本文件也可以直接点文件右上角的铅笔图标编辑。
3. 从本机的 `C:\Users\Named\Desktop\normal_talk\plugins\dsh-wait-music` 目录拖入需要更新的文件。确保 `package.json`、`cordis.patch.yml`、`README.md` 仍在仓库根目录，`docs` 与 `locale` 保持原来的相对路径。
4. 填写 Commit message（例如 `Update docs and volume defaults`），点 **Commit changes** 保存。
5. 如果是已安装 DSH 插件的机器，可在插件管理器里更新/重载，或重新安装该 GitHub 地址来拉取新版本。

**不要上传**以下内容：

- 任何 `.mp3` / `.wav` 等音频文件（默认歌曲有版权，仓库只分发代码和文档）；
- `activity.log`（本地测试诊断日志）；
- `.git`、`node_modules` 或本机 profile 配置。

发布版默认 `volume` 为 `0.45`（此前 `0.9` 的 50%）。个人可以在自己 profile 的 `cordis.patch.yml` 中按 id `dsh-wait-music` 覆盖音量；这类个人设置不会写进 GitHub 仓库。

## 检查发布内容

仓库根目录应包含：

```text
package.json
cordis.patch.yml
index.js
player.ps1
README.md
CHANGELOG.md
GITHUB_UPLOAD.md
LICENSE
icon.svg
docs/DETAIL.md
locale/en.json
locale/zh.json
```

其中 `package.json` 的 `name` 为 `dsh-wait-music`，`dsh.bundle.patch` 指向 `./cordis.patch.yml`。
