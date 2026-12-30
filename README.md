# s20p-openwrt

CLX-S20P（MT7986A / 2GB DDR4 / 128GB eMMC / 双 2.5G + 5 口千兆 / M.2 / AX6000）的 **OpenWrt 叠加仓**。

> **详细刷机教程见 [FLASHING.md](FLASHING.md)**（从原厂备份、刷 U-Boot/GPT，到 U-Boot 网页/LuCI/命令行刷固件与排障）。

本仓不含 OpenWrt 源码，只放"让它认识这块板子"所需的几个文本文件。CI 在构建时按固定提交克隆 `openwrt/openwrt`，把本仓内容叠上去再编译。

## LuCI 界面

![CLX-S20P OpenWrt LuCI Pulse 主题概览](docs/images/luci-overview.jpg)

*CLX-S20P 运行 OpenWrt 25.12 + LuCI Pulse 主题（深色玻璃），概览页展示硬件状态、转发引擎与核心服务运行情况*

## 为什么不用 fork

- 上游更新只需要改 `OPENWRT_REF` 一个变量，不用 merge
- 本仓只有几个文本文件，改动面一目了然
- fork 一个 1.5GB 的仓来放几个文件，审计成本反而更高

## 结构

```
├── .github/workflows/build.yml        # 构建流程
├── dts/
│   ├── mt7986a-clx-s20-common.dtsi    # 板级公共部分（eMMC/交换机/2.5G PHY/无线）
│   └── mt7986a-clx-s20p.dts           # S20P 差异部分
├── patch/
│   └── 0001-filogic-add-clx-s20p.patch    # 在 filogic.mk 里追加设备定义
└── README.md
```

DTS 来自 `chasey-dev/immortalwrt-mt798x-rebase` 的 `25.12` 分支 `target/linux/mediatek/dts-ext/`，
纯文本、可审计，不含二进制。

## 无线走开源 mt76，不是闭源 mt_wifi

设备定义用 `kmod-mt7915e` + `kmod-mt7986-firmware`，与官方 `jdcloud_re-cp-03` 等 MT7986 eMMC 机型一致。

MT7986 在 mt76 里位于 **`mt7915` 模块**下（mt76 没有独立的 `mt7986/` 目录），
`mt7915/eeprom.h` 中定义 `MT7975_DUAL_ADIE = 0xd`，本机实测 `sku:0xd, ADIE=MT7975`，
即双片 MT7975，mt76 原生命中，配套固件 `mt7986_eeprom_mt7975_dual.bin` /
`mt7986_rom_patch_mt7975.bin` / `mt7986_wm_mt7975.bin` 都在固件目录里。

构建流程有硬断言：`.config` 或产物里一旦出现 `mt_wifi` / `WOCPU`，立即失败。

## 产物

`sysupgrade.bin` —— 一个 ustar tar，两个成员：

```
sysupgrade-mediatek_filogic/
├── kernel     FIT（kernel + DTB，bootargs 来自 DTB 的 chosen）
└── root       squashfs
```

这是原厂 `sysupgrade` 认的格式，也是 OpenWrt 里 118 个设备在用的标准写法
（`IMAGE/sysupgrade.bin := sysupgrade-tar | append-metadata`）。

## 本机启动链（实测）

| 环节 | 证据 |
|---|---|
| U-Boot 版本 | `/proc/device-tree/chosen/u-boot,version` = `2022.10` |
| 引导配置 | `chosen/u-boot,bootconf` = `config-1` |
| p4 是 FIT | p4 首 4 字节 `d0 0d fe ed`，描述串 `ARM64 OpenWrt FIT` |
| bootargs 来源 | FIT 内 DTB 的 `/chosen/bootargs` |
| 启动参数 | `root=PARTLABEL=rootfs rootwait rootfstype=squashfs,f2fs` |
| 分区查找 | `/lib/upgrade/mmc.sh`：`blkid -t PARTLABEL=kernel` / `PARTLABEL=rootfs` |
| overlay | rootfs 分区内、squashfs 之后按 64KiB 对齐处建 f2fs（即 `loop0`） |

结论：**U-Boot 按分区标签找 `kernel` 和 `rootfs`**，`bootargs` 来自 FIT 里的 DTB。
所以只要保持这两个标签和 `chosen/bootargs` 不变，原厂 U-Boot 一行都不用改。

## 分区表方案

**p1–p4 一个字节都不能动**，只扩 p5、后移 p6。

| 分区 | label | 起始扇区 | 大小 | 处理 |
|---|---|---|---|---|
| p1 | ubootenv | 8192 | 512 KiB | 不动 |
| p2 | factory（e2p 校准） | 9216 | 2 MiB | **绝对不动** |
| p3 | fip（U-Boot） | 13312 | 2 MiB | 不动 |
| p4 | kernel | 17408 | 32 MiB | 不动 |
| p5 | rootfs | 82944 | 256 M → **4096 M** | 同起点，向后扩 |
| p6 | storage | 607232 → **8471552** | 剩余 ≈110 GiB | 起点后移，重建 |

### 为什么不能用官方 `mt798x-gpt emmc`

官方布局把 fip 放在 6.5–10.5 MiB、recovery 放在 12–44 MiB、production 从 64 MiB 起。
而本机 p4（`kernel`）起点是 8.5 MiB —— **正好落在官方 fip 的中间**。
刷那张表会覆盖 fip，机器无法从 eMMC 启动。所以本项目的设备定义里**不产出 gpt.bin**。

### 扩 p5 的代价

分区起点移动会让该分区里的文件系统失效（超级块固定在分区偏移 0）。
所以 p6 无法"平移"，只能重建：原来 83.7 GiB 的 PCDN 缓存（`docker/`、`watcher_data/`）会丢失。
刷机前把 `aes_key`、`unique_id`、`work.conf`、`worktask.conf`、`work_service.ipk` 拷出来即可，
这几个文件加起来不到 40 KiB。

## 构建

Actions 页面手动触发，或向 `main` 推送改动。

## 升级 OpenWrt

1. 查上游新提交：`git ls-remote https://github.com/openwrt/openwrt.git refs/heads/openwrt-25.12`
2. 改 `build.yml` 里的 `OPENWRT_REF`
3. 推送，等 CI
4. `git apply` 若报冲突，说明 `filogic.mk` 上下文变了，手动调整 patch 的上下文行（只涉及插入位置附近几行）

## 刷机教程

详见 **[FLASHING.md](FLASHING.md)**。简要流程：

1. **先备份** 原厂 p1–p5、GPT、BL2 与 `/permanent_config` 关键文件到电脑。
2. 在 SSH 中把 `s20p-uboot` Release 的 FIP 写入 p3（核对分区与 SHA-256，回读一致）。
3. 断电按住 Reset 上电 6 秒进入 U-Boot 网页 `http://192.168.1.1`。
4. 先上传 `GPT-clx-s20p-4096M-uboot-34s.bin`（4G rootfs），再上传 `sysupgrade.bin`。
5. 重启后访问 `http://192.168.8.1`，默认 `root` / `password`。

> 原厂 U-Boot 没有本项目网页救援界面；首次迁移必须先按 `s20p-uboot` 仓库的 [FLASHING.md](https://github.com/seayang888/s20p-uboot/blob/clx-s20p/FLASHING.md) 写 FIP。后续升级只需在 U-Boot 网页或 LuCI 上传 sysupgrade，不再需要重刷 GPT/FIP。
