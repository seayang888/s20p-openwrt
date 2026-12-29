# CLX-S20P OpenWrt 刷机教程（固件篇）

本教程对应 **s20p-openwrt** 仓库产出的 CLX-S20P（MT7986A / 2GB DDR4 / 128GB eMMC / 2×2.5G + 5×1G / Wi-Fi 6）自编译 OpenWrt 固件。

> **前置条件**：本固件使用 4G rootfs 分区表（p5=4096MiB，p6 后移），并要求使用本项目的网页救援 U-Boot。
> 如果你的机器还是**原厂 OpenWrt 21.02 / 原厂 U-Boot**，请先按 U-Boot 仓库的教程完成「备份 → 写 p3 FIP → U-Boot 网页刷 GPT + 固件」：
> <https://github.com/seayang888/s20p-uboot/blob/clx-s20p/FLASHING.md>
> 刷好本项目的 U-Boot 和 4G GPT 之后，后续升级只需要看本教程。

### 首次迁移需要的 U-Boot / GPT 下载地址

- **U-Boot FIP（v1.2）**：<https://github.com/seayang888/s20p-uboot/releases/download/v1.2/fip-mt7986_clx_s20_SP2-Yuzhii-dhcpd_md5-350363906ce94377f9af8791311ae901.bin>
- **4G GPT 分区表（v1.2，固定文件名）**：<https://github.com/seayang888/s20p-uboot/releases/download/v1.2/GPT-clx-s20p-4096M-uboot-34s.bin>
  - 最新版固定链接：<https://github.com/seayang888/s20p-uboot/releases/latest/download/GPT-clx-s20p-4096M-uboot-34s.bin>
- **U-Boot 仓库 Releases**：<https://github.com/seayang888/s20p-uboot/releases>
- **OpenWrt 固件 Releases**：<https://github.com/seayang888/s20p-openwrt/releases>

> 如果 s20p-uboot 已发布比 v1.2 更新的版本，FIP 文件名中的 md5 会变化，请到 Releases 页面下载最新附件；GPT 文件名固定，可直接使用上面的 latest 链接。

---

## 1. 固件特点与默认值

最新构建（GitHub Actions 自动发布 Release，tag 形如 `clx-s20p-openwrt-rN`）包含：

- **OpenWrt 25.12-SNAPSHOT（mediatek/filogic）**，Linux 6.x，mt76 开源无线驱动。
- **LuCI + uhttpd + 中文语言包**，开箱即用 Web 管理。
- **Pulse 主题**已编入并设为默认主题（同时保留 Cream/Rose 主题）。
- **86 个显式常用 kmod**：USB/存储、ext4/exFAT/NTFS/F2FS、4G/串口、VPN/隧道、透明代理、nftables 扩展、QoS/BBR、LED/GPIO/PWM 风扇温控等；连同自动依赖，镜像实际带约 **195 个 `kmod-*` 包**。
- **7 口网络映射修复**：
  - `lan1`–`lan5`：5 个千兆 LAN 口（MT7531）
  - `lan6`：2.5G LAN 口（MT7531 port5 + RTL8221B）
  - `eth1`：2.5G WAN 口（MT7986 GMAC1 + RTL8221B）
  - `eth0` 为 CPU 到交换芯片的内部 fixed-link，不是物理网口
- **4G rootfs**：p5 `rootfs` 扩到 4096MiB，p6 `storage` 为剩余约 110GiB（首次刷 GPT 会重建 p6，原 p6 内容丢失）。
- 固件启动链：U-Boot 按 `PARTLABEL=kernel`（p4）和 `PARTLABEL=rootfs`（p5）引导，overlay 为 rootfs 分区内 squashfs 之后的 f2fs。

### 首次启动默认配置

| 项目 | 默认值 |
|---|---|
| LAN IP | `192.168.8.1/24` |
| 用户名 | `root` |
| 密码 | `password` |
| 默认主题 | Pulse（`/luci-static/pulse`） |
| 2.4G AP | 开启，SSID `OpenWrt`，默认无加密 |
| 5G AP | 开启，SSID `OpenWrt`，默认无加密 |
| WAN | `eth1`（2.5G），默认 DHCP 客户端 |
| SSH | Dropbear 22 端口 |
| Web | uhttpd 80 端口 |

> 首次启动后请立即做两件事：① 修改 root 密码；② 给 2.4G/5G Wi-Fi 加 WPA2/WPA3 密码（默认是开放网络）。

---

## 2. 备份原厂固件（首次刷机必做）

如果设备还在原厂 OpenWrt 21.02，**在写 U-Boot / 刷 GPT 之前必须先把原厂分区备份到电脑**。`/tmp` 是内存盘，重启后备份会消失，不能只留在设备里。

### 2.1 登录原厂系统

原厂默认地址一般是 `192.168.8.1`。如果 SSH 22 端口进不去，先 Telnet 登录并开启 Dropbear：

```sh
telnet 192.168.8.1
```

```sh
uci set dropbear.@dropbear[0].enable='1'
uci commit dropbear
/etc/init.d/dropbear restart
```

然后从电脑 SSH 登录：

```bash
ssh root@192.168.8.1
```

### 2.2 在设备上备份 p1–p5、GPT、BL2 和 permanent_config

建议逐条执行并检查没有报错、`/tmp` 空间足够：

```sh
mkdir -p /tmp/s20p-backup
cd /tmp/s20p-backup

# 原厂 p1-p5 分区
dd if=/dev/mmcblk0p1 of=mmcblk0p1_uboot-env.bin bs=1M conv=fsync
dd if=/dev/mmcblk0p2 of=mmcblk0p2_factory.bin bs=1M conv=fsync
dd if=/dev/mmcblk0p3 of=mmcblk0p3_fip.bin bs=1M conv=fsync
dd if=/dev/mmcblk0p4 of=mmcblk0p4_kernel.bin bs=1M conv=fsync
dd if=/dev/mmcblk0p5 of=mmcblk0p5_rootfs.bin bs=1M conv=fsync

# 原厂 GPT（前 34 扇区：PMBR + 主 GPT + 分区表）
dd if=/dev/mmcblk0 of=mmcblk0_gpt.bin bs=512 count=34 conv=fsync

# BL2（只备份，不要重写）
dd if=/dev/mmcblk0boot0 of=mmcblk0boot0_bl2.bin bs=1M conv=fsync

# permanent_config 关键配置/缓存（太大时至少拷出小文件，例如 aes_key、unique_id、work*.conf 等）
if [ -d /permanent_config ]; then
  tar -czf permanent_config.tar.gz -C /permanent_config . 2>/dev/null || true
fi

sha256sum * > SHA256SUMS
sync
ls -lh
```

> 说明：
> - `mmcblk0p5_rootfs.bin` 约 256MB；`/tmp` 是 tmpfs，本机 2GB 内存一般够用，但请先 `df -h /tmp` 确认空间。
> - `mmcblk0p2_factory.bin` 是每台机器独有的 e2p 校准数据，**绝不能丢、也绝不能写别人的备份**。
> - 后续刷 4G GPT 会重建 p6，原 p6 里的 PCDN 缓存会丢失，所以 `/permanent_config` 里需要保留的小文件务必先备份。

### 2.3 把备份拷到电脑并校验

必须在重启前完成。Linux / macOS / WSL 可用：

```bash
mkdir -p s20p-backup
for f in mmcblk0p1_uboot-env.bin mmcblk0p2_factory.bin mmcblk0p3_fip.bin \
         mmcblk0p4_kernel.bin mmcblk0p5_rootfs.bin mmcblk0_gpt.bin \
         mmcblk0boot0_bl2.bin permanent_config.tar.gz SHA256SUMS; do
  ssh root@192.168.8.1 "cat /tmp/s20p-backup/$f" > "s20p-backup/$f"
done
cd s20p-backup && sha256sum -c SHA256SUMS
```

Windows 请使用二进制安全方式（如 `scp -O` 或 paramiko）拉取，不要在 PowerShell 里用文本重定向写二进制；拷完后重新计算 SHA-256 与设备端 `SHA256SUMS` 比对。

> 如果设备已经在运行我们编译的 OpenWrt、只是普通升级，不需要重做以上原厂分区备份；直接用 LuCI 的「备份/升级 → 生成备份」保存配置即可。

---

## 3. 下载并校验固件

打开本仓库 Releases（<https://github.com/seayang888/s20p-openwrt/releases>），下载最新版本：

| 文件 | 用途 |
|---|---|
| `openwrt-mediatek-filogic-clx_s20p-squashfs-sysupgrade.bin` | **正式刷机包**（U-Boot 网页 / LuCI / `sysupgrade` 都刷它） |
| `openwrt-mediatek-filogic-clx_s20p-initramfs-kernel.bin` | 内存验证包（RAM 启动，不写 eMMC，用于救砖/验证） |
| `*.manifest` | 包清单，可核对版本与 kmod |
| `sha256sums` / `SHA256SUMS.txt` | 哈希校验 |

电脑端先校验（把文件名替换成实际下载的名字）：

```bash
sha256sum openwrt-mediatek-filogic-clx_s20p-squashfs-sysupgrade.bin
```

与 Release 里的 `sha256sums` / `SHA256SUMS.txt` 一致再刷。Windows PowerShell：

```powershell
Get-FileHash .\openwrt-mediatek-filogic-clx_s20p-squashfs-sysupgrade.bin -Algorithm SHA256
```

---

## 4. 刷机方式 A：U-Boot 网页刷写（推荐，最稳）

适用于：
- 首次从原厂迁移（先按 U-Boot 仓库教程刷好 FIP 和 4G GPT）；
- 系统起不来、Web 进不去、需要清配置重刷；
- 想彻底干净安装。

### 步骤

1. **给路由器断电**。
2. 电脑用网线直连路由器 LAN 口，关闭 Wi-Fi、代理、VPN。
3. 按住机身 **Reset 键**，同时上电，保持约 **6 秒** 后松开。
4. 电脑网卡设为自动获取 DHCP（或手动 `192.168.1.2/24`）。
5. 浏览器打开：`http://192.168.1.1`，进入 **S20P Firmware Lab** 页面。
6. 如果是第一次从原厂 256M rootfs 过来：**先上传 4G GPT**：
   - 文件：`GPT-clx-s20p-4096M-uboot-34s.bin`
   - 等待上传成功。
   - 注意：**刷 GPT 会重建 p6，原 p6 数据丢失**；以后日常升级不需要再刷 GPT。
7. 在固件上传区域选择：
   - 文件：`openwrt-mediatek-filogic-clx_s20p-squashfs-sysupgrade.bin`
   - 上传并等待刷写完成。
8. 刷完后路由器重启。电脑网卡改回自动获取 DHCP（或手动 `192.168.8.2/24`）。
9. 浏览器访问 `http://192.168.8.1`，用户名 `root`，密码 `password`。

> 刷写期间不要断电、不要拔网线、不要关闭页面。

---

## 5. 刷机方式 B：在现有 OpenWrt 里升级

适用于设备已经运行本项目的 OpenWrt（U-Boot 和 4G GPT 已经就位）。

### 5.1 LuCI 网页升级

1. 浏览器打开 `http://192.168.8.1`，登录 LuCI。
2. 进入 **系统 → 备份/升级**（System → Backup / Flash Firmware）。
3. 在「刷写新固件」处选择 `openwrt-mediatek-filogic-clx_s20p-squashfs-sysupgrade.bin`。
4. 选择是否保留配置：
   - **取消勾选「保留配置」**：干净安装，应用固件默认值（IP `192.168.8.1`、密码 `password`、Pulse 主题、默认开启无线）。
   - **勾选保留配置**：保留当前 IP/密码/无线/网络配置；注意这样**不会应用新固件的默认 IP/密码/主题/无线默认值**。
5. 点击刷写，等待设备自动重启（约 1–2 分钟），期间不要断电。

### 5.2 SSH 命令行升级

先把固件传到设备 `/tmp`：

```bash
scp -O openwrt-mediatek-filogic-clx_s20p-squashfs-sysupgrade.bin root@192.168.8.1:/tmp/sysupgrade.bin
```

SSH 登录后校验并刷写：

```sh
sha256sum /tmp/sysupgrade.bin   # 与 Release 哈希一致

# 不保留配置（推荐用于应用新默认值；会清空当前自定义配置）
sysupgrade -n /tmp/sysupgrade.bin

# 如果要保留当前配置，则去掉 -n：
# sysupgrade /tmp/sysupgrade.bin
```

设备会自动重启，等待 1–2 分钟后重新访问 `http://192.168.8.1`。

---

## 6. 首次启动检查清单

启动完成后按顺序检查：

1. **登录**：`http://192.168.8.1`，`root` / `password` 能登录。
2. **主题**：右上角/系统设置里确认默认主题是 Pulse（深色玻璃）。
3. **端口映射**：进入 **网络 → 接口** 及概览「端口状态」，应能看到：
   - LAN 桥 `br-lan` 包含 `lan1 lan2 lan3 lan4 lan5 lan6`
   - WAN 接口设备为 `eth1`（2.5G）
   - 不应再出现只有 lan1–lan4 的旧映射
4. **无线**：**网络 → 无线** 应显示 2.4G（radio0）和 5G（radio1）两个 AP，SSID 均为 `OpenWrt`，默认已启用。
5. **有线连通性**：逐个插网线测试 7 个物理口；`eth1` 是 WAN，其余 6 个是 LAN。
6. **kmod**：SSH 执行 `opkg list-installed`（或新版本 `apk list --installed`）可看到大量 `kmod-*`；`cat /etc/openwrt_release` 确认版本。
7. **安全设置**：
   - **系统 → 管理**：修改 root 密码；
   - **网络 → 无线**：给 2.4G/5G 设置 WPA2/WPA3 密码；
   - 如不需要默认开放的 Wi-Fi，先设密码再接入外网。

---

## 7. 常见问题排查

### 刷完找不到 Web / 进不去 `192.168.8.1`

- 确认电脑网卡 IP 在 `192.168.8.0/24` 网段或自动获取 DHCP；关闭代理/VPN。
- 新固件首次启动会创建 f2fs overlay，等待 1–2 分钟再刷新。
- 若是从原厂 256M rootfs 直接刷 sysupgrade 而没先刷 4G GPT，overlay 可能创建失败：重新进 U-Boot 网页，先上传 4G GPT，再上传 sysupgrade。
- 若还保留着旧配置，IP 可能仍是 `192.168.1.1`（旧 live 配置）；可用 `sysupgrade -n` 清配置重刷，或在 U-Boot 网页重刷并清除配置。

### 概览里仍只有 lan1–lan4，没有 lan5/lan6

- 确认刷的是包含 `patch/0003-filogic-s20p-network-ports.patch` 的固件（最新 Release）。
- 旧固件的 `/etc/board.json` 可能是旧的：可 SSH 检查 `cat /etc/board.json`，`lan.ports` 应为 `lan1 lan2 lan3 lan4 lan5 lan6`，`wan.device` 应为 `eth1`。
- 用 `ls /sys/class/net/br-lan/brif/` 确认桥成员；如文件是旧的，执行 `sysupgrade -n` 清配置重刷最新版。

### 刷完没有无线

- 新固件默认无线是开启的；如果用的是旧镜像或保留旧配置，检查 `uci show wireless`。
- 确认无线驱动 `kmod-mt7915e`、`kmod-mt7986-firmware` 已加载：`lsmod | grep mt79`、`dmesg | grep -i mt76`。

### 忘记密码 / Web 打不开

- 可以进 U-Boot 网页（断电 → 按住 Reset 上电 6 秒 → `http://192.168.1.1`）重新上传 `sysupgrade.bin`（不保留配置），恢复默认 `root` / `password`。
- 或者用 `initramfs-kernel.bin` 做 RAM 启动验证/救砖。

### 升级后配置还在、默认 IP/密码没变

- 因为升级时勾选了「保留配置」或用了不带 `-n` 的 `sysupgrade`。默认值只对全新配置生效；需要默认值请用 `sysupgrade -n` 或 U-Boot 网页重刷清配置。

### 刷机失败/变砖

1. 不要反复断电重启；先重新进 U-Boot 网页（Reset 6 秒）重传 sysupgrade。
2. 若 U-Boot 网页也进不去，使用 TTL 115200 8N1 接 UART 查看启动日志。
3. GPT 问题可在 U-Boot 网页重传 `GPT-clx-s20p-4096M-uboot-34s.bin`；不要用官方 `mt798x-gpt emmc` 分区表。

---

## 8. 从源码构建（可选）

本仓库不包含 OpenWrt 源码，只叠加设备定义、补丁和 overlay 文件：

- `.github/workflows/build.yml`：Actions 自动构建并发布 Release；推送 `main` 或手动 `workflow_dispatch` 触发。
- `dts/`：`mt7986a-clx-s20-common.dtsi`、`mt7986a-clx-s20p.dts`，定义 eMMC/交换机/2.5G PHY/无线。
- `patch/0001...`：在 `filogic.mk` 中增加 `clx_s20p` 设备定义。
- `patch/0003-filogic-s20p-network-ports.patch`：修改 `02_network`，把 `clx,s20p` 映射为 LAN `lan1 lan2 lan3 lan4 lan5 lan6` + WAN `eth1`。
- `files/`：Pulse 主题文件、`etc/uci-defaults/80-luci-theme-pulse`、`etc/uci-defaults/99-s20p-defaults`（默认 IP、密码哈希、无线启用、默认主题）。
- 构建配置中固定了 86 个常用 kmod；如需新增模块，改 `build.yml` 的 `CONFIG_PACKAGE_kmod-*=y` 清单后重新触发构建。

---

## 9. 相关仓库

- OpenWrt 固件仓库（本仓库）：<https://github.com/seayang888/s20p-openwrt>
- U-Boot / FIP / GPT 仓库及首次刷机教程：<https://github.com/seayang888/s20p-uboot/blob/clx-s20p/FLASHING.md>