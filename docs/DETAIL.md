# 钱包靓号生成器

在左侧栏「钱包靓号」页面里填前缀（T 后面接的字符）或后缀、要几个、用几个线程，点「开始生成」。本机多线程计算，实时显示已试次数、速度和命中的地址，可以暂停、继续、停止。

- 每个命中的私钥立刻用你的口令加密（scrypt + AES-256-GCM）存进本机私钥库 `~/.dsh/dsh-vanity-wallet/vault.json`，文件里只有密文。
- 要看私钥，在页面上点「查看私钥」并输入口令，一分钟后自动隐藏；删除一条也要口令。
- 口令忘了，库里的私钥就解不开，请自己记好。
- 助手只有只读工具 `vanity_wallet_status`，能看进度和地址，拿不到私钥和口令，也不能开任务。
- 只生成 TRON 地址，不签名、不转账、不联网。

Vanity wallet generator: search TRON vanity addresses on this machine; matching keys are encrypted into a local vault and shown only on the page with your passphrase. The assistant gets read-only progress and addresses. No signing, transfers, or network access.
