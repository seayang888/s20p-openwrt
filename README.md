# s20p-openwrt

CLX-S20P（MT7986A / 2GB DDR4 / 128GB eMMC / 双 2.5G）的 **OpenWrt 叠加仓**。

本仓不含 OpenWrt 源码，只放"让它认识这块板子"所需的几个文件。CI 在构建时按固定提交克隆 `openwrt/openwrt`，把本仓内容叠上去再编译。

## 为什么不用 fork

- 上游更新只需要改 `OPENWRT_REF` 一个变量，不用 merge
- 本仓只有 4 个文件，改动面一目了然
- fork 一个 1.5GB 的仓来放 4 个文件，审计成本反而更高

## 结构

```
├── .github/workflows/build.yml   # 构建流程
├── dts/
│   ├── mt7986a-clx-s20-common.dtsi   # 板级公共部分（eMMC/交换机/2.5G PHY/无线）
│   └── mt7986a-clx-s20p.dts          # S20P 差异部分
├── patch/
│   └── 0001-filogic-add-clx-s20p.patch   # 在 filogic.mk 里追加设备定义
└── README.md
```

DTS 来自 `chasey-dev/immortalwrt-mt798x-rebase` 的 `25.12` 分支 `target/linux/mediatek/dts-ext/`，
本身是纯文本、可审计，不含任何二进制。

## 无线走开源 mt76，不是闭源 mt_wifi

设备定义里用的是 `kmod-mt7915e` + `kmod-mt7986-firmware`，与官方 `jdcloud_re-cp-03`
等 MT7986 eMMC 机型一致。

MT7986 在 mt76 里位于 **`mt7915` 模块**下（mt76 没有单独的 `mt7986/` 目录），
其中 `mt7915/eeprom.h` 定义：

```c
MT7975_DUAL_ADIE = 0xd,
```

本机实测 `sku:0xd, ADIE=MT7975`，即双片 MT7975 配置，mt76 原生支持，
并有配套的 `mt7986_eeprom_mt7975_dual.bin` / `mt7986_rom_patch_mt7975.bin` / `mt7986_wm_mt7975.bin`。

构建流程中有一条硬性断言：`.config` 或产物里一旦出现 `mt_wifi` / `WOCPU`，构建立即失败。

## 构建

Actions 页面手动触发，或向 `main` 推送改动。

产物：

| 文件 | 用途 |
|---|---|
| `sysupgrade.itb` | 系统镜像（FIT，含内核与 rootfs） |
| `gpt.bin` | 官方 `mt798x-gpt` 生成的分区表 |

CI 会把 sha256 打到 job summary，并上传 artifact。

## 分区表说明

`gpt.bin` 由 OpenWrt 官方 `Build/mt798x-gpt` 生成，布局：

| 分区 | 偏移 | 大小 |
|---|---|---|
| ubootenv | 4M | 512K |
| **factory** | **4608k（扇区 9216）** | 2M |
| fip | 6656k（扇区 13312） | 4M |
| recovery | 12M | 32M |
| production | 64M | `ROOTFS_PARTSIZE`（=2048M） |

**factory 与 fip 的起始偏移和原厂完全一致**，所以 e2p 校准数据不会被移动、仍可读取。

与第三方那份 `GPT_EMMC-clx_s20l&s20p-rootfs2048M-all.bin` 相比，官方生成器不会出现
`alternate_lba` 指向自身的问题，且不依赖任何人的二进制。

> 注意：`production` 从 64M 开始，而原厂 `permanent_config` 从扇区 607232（≈296M）开始
> 之前的区域会被覆盖。刷机前务必先备份该分区里的 `aes_key`、`unique_id`、`work.conf` 等文件。

## 升级 OpenWrt

1. 查上游新提交：`git ls-remote https://github.com/openwrt/openwrt.git refs/heads/openwrt-25.12`
2. 改 `build.yml` 里的 `OPENWRT_REF`
3. 推送，等 CI
4. 如果 `git apply` 报冲突，说明 `filogic.mk` 有改动 —— 手动调整 patch 的上下文行即可（只涉及插入位置附近几行）

## 首次刷机前置检查（必做）

原厂是 `kernel`（32M，扇区 17408）+ `rootfs`（256M，扇区 82944）的分离布局，
而官方 mt798x emmc 布局是单个 `production` 分区（64M 起）。

**两套布局不兼容，不能"只刷 sysupgrade、保留原分区表"。** 刷机前必须确认：

1. 读出 U-Boot 环境变量，确认 `bootcmd` 实际从哪个分区/偏移加载 FIT
2. 确认现有 fip 是否为 gptfix 版本（副 GPT 指向错误的版本不能配合新 GPT）
3. 备份：p1（u-boot-env）、p2（factory）、p3（fip）、p6 里的关键文件
4. 备一条 UART（TTL）恢复路径

顺序建议：先备份 → 再刷 `gpt.bin` → 再写 `sysupgrade.itb` → 每次操作后 `gpt verify`。
