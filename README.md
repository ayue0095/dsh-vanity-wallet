# 钱包靓号生成器（dsh-vanity-wallet）

DeepSeek Harness 插件：在本机不停生成 TRON 钱包，找出你想要的靓号地址。

A DeepSeek Harness plugin that searches for TRON vanity addresses on your own machine. English summary at the end.

## 能做什么

- 左侧栏多一个「钱包靓号」页面。填前缀（T 后面接的字符）或后缀（地址结尾）、要几个、用几个线程，点「开始生成」。
- 多线程在本机计算，页面上实时看到已试次数、速度、用时和命中的地址；可以暂停、继续、停止。
- 每个命中的私钥**立刻**用你的口令加密存进本机私钥库，再计数。达到数量自动停止；停止前在路上的命中也照样入库，不会丢。
- 私钥库只存密文。要看某个地址的私钥，在页面上点「查看私钥」并输入口令；一分钟后自动隐藏。删除一条也要口令。
- 助手（模型）只有一个只读工具 `vanity_wallet_status`：看任务进度和库里的地址。它**拿不到**私钥和口令，也不能开任务。

## 不做什么

- 不签名、不转账、不广播交易、不联网。它只生成地址和对应的私钥。
- 现在只支持 TRON。

## 安全设计

| 环节 | 做法 |
|---|---|
| 随机数 | 每批用系统安全随机数（`crypto.randomBytes`）取一个随机起点 k，拒绝采样保证均匀 |
| 推导 | `@noble/curves` 的 secp256k1 → keccak256 后 20 字节 → `0x41` 前缀 → base58check |
| 并行 | 每个「线程」其实是一个独立子进程（用 DSH 自己的可执行文件加 `ELECTRON_RUN_AS_NODE=1` 启动）。Electron 里的 worker 线程共用一块 V8 内存区，这种计算开多线程反而变慢，独立进程才能按核数增加 |
| 加速 | 同一批里从 k·G 开始连续加 G（k, k+1, …, k+1023），比每个私钥都做一次标量乘法快五倍多；每批重新取随机起点 |
| 命中复核 | 命中后用私钥从头再算一遍地址，对得上才经进程间管道（只在内存里）交给 Host 加密入库 |
| 私钥库 | 口令 → scrypt（N=2^17, r=8, p=1）→ AES-256-GCM，每条随机 IV，地址作为附加认证数据；文件权限 0600，先写临时文件再改名 |
| 口令 | 只在开任务、查看、删除时用一次；任务运行期间内存里只留派生出的密钥，任务结束清零 |
| 查看私钥 | 解密后再从私钥算一遍地址，对不上就不显示 |

私钥库文件：`~/.dsh/dsh-vanity-wallet/vault.json`。**口令忘了，库里的私钥就再也解不开。** 请自己另外备份口令和重要的私钥。

关于「连续私钥」：同一批 1024 个私钥是相邻的整数。如果你把其中一个私钥泄露给别人，理论上别人可以试它前后 1024 个以内的私钥。两个命中落在同一批里的概率极低；但请不要公开任何私钥。

## 速度和难度

在 Apple M 系列（10 核）上实测：1 个线程约 10 万次/秒，9 个线程合计约 50 万次/秒（效率核慢一些）。平均要试的次数：后缀每个字符约 58 倍；不区分大小写时字母约 29 倍；前缀第一个字符只会是 `9ABCDEFGHJKLMNPQRSTUVWXYZ` 之一，约 25 倍。例如：

| 规则 | 平均次数 | 9 线程约 |
|---|---|---|
| 后缀 4 位 | 1100 万 | 25 秒 |
| 后缀 5 位 | 6.6 亿 | 22 分钟 |
| 后缀 6 位 | 380 亿 | 21 小时 |

## 安装

在 DeepSeek Harness 里：**插件** → **添加插件**，选这个文件夹（先在文件夹里运行一次 `npm install`）。

## 自测

```sh
npm install
npm test   # 公开向量（私钥 1、2 对应的 TRON 地址）、规则校验、完整跑一个任务、私钥库加解密
```

## 来历

从我自己早先的 Rust 版本（旧桌面工作台里的「钱包靓号」模块）改写成 DSH 插件。

## English

- Adds a **Vanity wallet** page to the left sidebar. Enter a prefix (after the leading `T`) and/or suffix, how many addresses you want and how many threads, then start.
- Every match is re-derived from its key, then encrypted at once with your passphrase (scrypt N=2^17 → AES-256-GCM, address as AAD) into `~/.dsh/dsh-vanity-wallet/vault.json` (mode 0600). Keys are shown only on the page after entering the passphrase, and hidden again after one minute.
- Each “thread” is a separate child process (DSH's own executable with `ELECTRON_RUN_AS_NODE=1`), because Electron worker threads share one V8 heap cage and slow down under this workload. About 100k tries/s for one process, about 500k/s for nine on a 10-core Apple M chip.
- Each batch starts from a fresh random scalar k (OS CSPRNG, rejection-sampled) and walks k·G + i·G for 1024 steps, which is over 5× faster than one scalar multiplication per key.
- The assistant only gets the read-only `vanity_wallet_status` tool (progress and public addresses). No signing, no transfers, no network access. TRON only for now.
- `npm test` checks the public vectors for private keys 1 and 2, rule validation, a full job, and vault encryption.

MIT License.
