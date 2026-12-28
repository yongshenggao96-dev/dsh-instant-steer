# DSH Instant Steer

Make a message you send while DeepSeek Harness (DSH) is working get read at the **next reasoning step after the current step finishes** — without waiting for the whole task and without cancelling the response in progress.

[中文说明](#中文说明)

## What it solves

DSH has two ways to deliver a message while an agent is busy:

| Delivery | Inbox | When the model reads it |
|---|---|---|
| Steer | `nextStep` | At the next model-step boundary |
| Queue (DSH default) | `nextTurn` | After the whole turn finishes |

So with the default **Queue** behavior, a correction or extra detail sent mid-task waits until everything is done. Some clients may keep that default even when a user presses Enter expecting to steer.

DSH Instant Steer bridges that gap. It listens for explicit user messages arriving at the inbox while an agent is running, and when such a message landed in `nextTurn`, it moves that same message to `nextStep`.

- The in-flight model request is **not cancelled**; already generated text stays intact.
- The running loop reads the message at its next step boundary and continues with it in the same turn.
- Messages already delivered as a native steer stay untouched.
- On enable/reload, direct user messages already queued on a running agent are promoted too.
- No configuration, network access, credentials, files or user data are needed.

## Install

From npm (once published):

```sh
dsh plugin --profile desktop add dsh-instant-steer
```

From GitHub:

```sh
dsh plugin --profile desktop add github:yongshenggao96-dev/dsh-instant-steer
```

Then restart or let DSH reload the profile. No settings are required.

To also make the composer label/Enter preference match, open **Settings → General → Interaction → Send behavior while busy** and choose **Steer** (optional; this plugin also handles messages submitted as Queue while running).

## Scope and behaviour

- Applies only to direct user messages from DSH clients (`source.kind === 'user'` and an RPC id).
- Leaves programmatic inputs alone: question-card replies (`user-question-reply`), parent/child agent messages, scheduled tasks, hooks and plan-mode command handlers.
- Steering is read at the **next step**, not mid-way through a single model generation or a tool that has not returned. A very long single step still finishes before the message is read.
- Use **Stop** or double `Esc` when you need to abort the entire task and discard queued input.
- The plugin only moves entries inside DSH's in-memory inbox queue. It writes no files and stores nothing.

## Compatibility and verification

- Tested on DSH `0.3.0-rc.4` desktop; the same inbox/agent APIs are present in `0.4.0-rc.1`.
- `npm test` covers queue→step promotion, untouched native steer, question replies, programmatic/idle messages, and activation sweep.
- Verified live in DSH: a message submitted as queue during an active turn was moved from `next-turn` to `next-step`, was read in the next model step of the same turn, and the turn was **not** aborted.

## License

MIT

---

## 中文说明

让 DSH 工作期间发来的补充内容，在**当前这一步结束后的下一段思考立刻被读到**，不用等整个任务结束，也**不会打断正在生成的回复**。

### 解决什么问题

DSH 原生有两种投递：

- **插话（Steer）**：放进 `nextStep`，下一个模型步骤边界读取；
- **排队（Queue，DSH 默认）**：放进 `nextTurn`，等整轮任务结束才读取。

如果客户端或「繁忙时的发送行为」还是默认的排队，工作时临时想到的补充会一直等到任务完成。本插件监听 `agent/inbox/inserted`：当客户端主动发来的用户消息（`source.kind === 'user'` 且带 `rpcId`）进入 `nextTurn`、且该 Agent 正在运行时，把同一条消息同步搬到 `nextStep`。

- 当前模型请求正常跑完，不取消、不报错、不丢已生成内容；
- 当前这一步结束后，下一步思考直接带上你的补充继续；
- 本身就是 `steer` 的消息保持原样；
- 插件启用/重载时，也会处理运行中 Agent 已经排队的直接用户消息；
- 无需配置，不联网、不读写用户文件、不保存密钥或数据。

### 用法

安装后即生效，无需配置。DSH 工作时在输入框直接按 Enter 发补充即可；希望界面也默认插话，可在「设置 → 通用 → 交互 → 繁忙时的发送行为」选「插话发送」。

### 边界

- 只处理桌面端、网页端、远程客户端主动发来的用户消息；问答卡回复、子代理/父子 Agent 消息、定时任务、钩子、计划模式命令等程序性输入不处理。
- 插话在**下一步**读取，不会塞进正在进行中的单次模型生成或尚未返回的工具调用；特别长的单步仍要等它自然结束。
- 要立即停止整个任务并丢弃排队内容，使用 Stop 或连按两次 Esc。
- 已验证：DSH `0.3.0-rc.4` 实机运行中，一条以排队模式发出的消息被搬到 `next-step`，在同一轮的下一步思考中被读到，本轮没有被中止。
