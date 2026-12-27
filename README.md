[English](README.en.md) | **简体中文**

# Airoha管理中心

`luci-app-airoha-manager` 是面向 Airoha AN7581 / W1700K 一类设备的 LuCI 管理应用。它把原先四个独立的应用 —— `luci-app-airoha-npu`、`luci-app-airoha-flowsense`、`luci-app-airoha-fancontrol`、`luci-app-ledcontrol` —— 合并为一个软件包、一个菜单入口，位于 **系统 → Airoha管理中心**。

界面语言自动跟随 LuCI：LuCI 为英文时显示英文，为简体中文时显示简体中文。中文界面由独立的语言包 `luci-i18n-airoha-manager-zh-cn` 提供，可单独编译、单独安装。

## 安装方法

### 方式一：apk 安装（推荐）

把编译好的 `.apk` 传到设备上（例如 `/tmp`），然后执行：

```sh
apk add --allow-untrusted luci-app-airoha-manager-*.apk
apk add --allow-untrusted luci-i18n-airoha-manager-zh-cn-*.apk
```

第二条是简体中文语言包，只有需要中文界面时才安装；使用英文界面只需第一条。

安装完成后，菜单会出现在 **系统 → Airoha管理中心**。postinst 会自动启用并启动 `fan`、`ledcontrol` 与 `npu-jitter` 三个服务、重载 rpcd，并清理 LuCI 缓存。若菜单没有立即出现，刷新页面或重新登录即可。

卸载软件包（`apk del luci-app-airoha-manager`）时，prerm 会停止并禁用三个服务，postrm 会删除 `/etc/config/` 下的 `fan`、`ledcontrol`、`npu-monitor` 配置文件，并注销所有 OpenWrt 网页登录会话，当前页面需要重新登录。

### 方式二：从源码编译

**在 OpenWrt 源码树中编译**

```sh
cd openwrt
./scripts/feeds update -a
./scripts/feeds install -a
git clone https://github.com/Arthur97172/luci-app-airoha-manager.git package/luci-app-airoha-manager
make menuconfig   # LuCI → Applications → luci-app-airoha-manager
make package/luci-app-airoha-manager/compile V=s
```

编译产物位于 `bin/packages/<架构>/base/`，按方式一安装即可。

**使用 OpenWrt SDK 编译**

使用 OpenWrt SDK（`openwrt-sdk-airoha-an7581_gcc-15.3.0_musl.Linux-x86_64`）：

```sh
bash tools/build.sh /path/to/openwrt-sdk-airoha-an7581_gcc-15.3.0_musl.Linux-x86_64
```

脚本会把本仓库软链接进 SDK 的 `package/` 目录，启用 `CONFIG_PACKAGE_luci-app-airoha-manager=m`，然后编译主包与中文语言包，产物同样位于 `bin/packages/<架构>/base/`。

> `luci-i18n-*` 在 `luci.mk` 中被声明为 `HIDDEN`，其 kconfig 符号没有 prompt，写进 `.config` 会在下一次 kconfig 运行时被静默丢弃；而设置 `CONFIG_LUCI_LANG_zh_Hans` 又会连带打开其他所有已选 LuCI 应用的中文翻译。因此脚本是在 make 命令行上传该符号，只影响本次调用。

## 功能简介

四个标签页共用同一个菜单入口。NPU状态、流程传感器与风扇控制共用一个 rpcd 后端 `luci.airoha_manager`（共 34 个方法），因此只需要一条 ACL 授权、一份硬件访问代码；灯光控制沿用标准的 `ledcontrol` UCI 配置与服务。

### 一、NPU状态

- **NPU 时钟与核心**：8× RISC-V 核心（经 PCIe RAM）的 NPU 频率与就绪状态
- **CPU 信息与调频**：当前频率、最高频率设置，调频策略可在内核提供的列表中切换（performance / powersave / ondemand / conservative / schedutil / userspace 等）
- **帧引擎**：PPE 引擎状态、PPE 初始化 / WDMA 环 / 流统计
- **PSE**：共享缓冲占用、各端口队列状态
- **保留内存**：各内存区域占用
- **硬件卸载开关**（点击即可启停）：硬件流卸载、VLAN 标签卸载、PPPoE 透传卸载、AP 模式加速
- **工作模式识别**：自动判别路由模式 / AP 模式，AP 模式下会提示哪些卸载项建议关闭

### 二、流程传感器

- **PPE 流监控表**：已绑定 / 未绑定表项、索引、原始流与转换后流
- **卸载统计与实时趋势**
- **WiFi 状态**：各频段（2.4 / 5 / 6 GHz）客户端数量与信号强度
- **以太网状态**：WAN（USXGMII 10G）、LAN2（USXGMII 10G）、内置交换机（1G LAN3/4）、10G PHY
- **网桥统计**：丢包增量
- **WAN 健康度与抖动**：由 `npu-jitter` 服务在后台持续测量，Ping 目标可点击修改（默认 `223.5.5.5`）
- **冲突告警**：检测会互相干扰的配置组合并给出提示
- **NPU 路径 / CPU 路径示意图**，每 5 秒实时刷新

### 三、风扇控制

分为 **状态** 与 **设置** 两个子标签页。

**状态**

- **实时趋势**：风扇转速、PWM、控制模式、风扇曲线预设四项概览，以及主板温度 / 风扇 PWM / 风扇转速三条实时曲线
- **温度**：CPU、主板、10G PHY、交换机 PHY，以及 2.4 / 5 / 6 GHz 射频温度

**设置**

- **控制模式**：自动（跟随曲线）/ 手动（固定转速）
- **曲线预设**：静音 / 均衡 / 性能 / 自定义
- **自定义曲线编辑器**：定义 5 个温度/PWM 点，曲线预览随输入实时更新

需要设备具备 NCT7802 硬件监控芯片，否则该页会显示"驱动不可用"

### 四、灯光控制

- **设备指示灯**：独立控制电源、Wi-Fi、USB 等状态指示灯
- **网口指示灯**：独立控制名称中带有 `wan`、`lan`、`port`、`eth`、`sw` 或 `gphy` 的 LED；Wi-Fi 指示灯归入设备指示灯
- **立即生效**：点击"保存并应用"后自动重启 `ledcontrol` 服务，无需重启设备
- 配置保存在 `/etc/config/ledcontrol`，兼容旧版单独的 `enable` 选项并自动迁移

## 环境要求

- OpenWrt（使用 apk 包管理器的快照版本）
- Airoha 目标平台（`@TARGET_airoha`，即 AN7581 / W1700K 一类设备）
- 依赖 `luci-base`、`kmod-br-netfilter`、`luci-compat`，由软件包自动安装
- 风扇控制页需要 NCT7802 硬件监控芯片

## 目录结构

```
Makefile                                          包定义
htdocs/luci-static/resources/view/airoha_manager/ 五个页面 npu.js / flowsense.js / fan_status.js / fan_settings.js / led_control.js
po/templates/                                     .pot 模板
po/zh_Hans/                                       简体中文翻译
root/etc/init.d/fan                               风扇服务
root/etc/init.d/ledcontrol                        灯光控制服务
root/etc/init.d/npu-jitter                        抖动测量服务
root/usr/libexec/npu-jitter-daemon                抖动测量守护进程
root/usr/libexec/rpcd/luci.airoha_manager         rpcd 后端（34 个方法）
root/usr/share/luci/menu.d/                       菜单定义
root/usr/share/rpcd/acl.d/                        权限定义
root/etc/config/                                  默认配置 fan / ledcontrol / npu-monitor
root/etc/uci-defaults/                            安装后修复可执行文件权限并迁移灯光配置
root/lib/upgrade/keep.d/                          卸载/升级时保留的 sysctl 配置
tools/build.sh                                    构建脚本
tools/test.sh                                     测试脚本
tools/check-i18n.js                               翻译一致性检查
```

## 版本约定

每次提交将 `PKG_VERSION` 的补丁版本号 +1（`1.0.4` → `1.0.5` → … → `1.0.9` → `1.1.0`），不再使用 `-rN` 发布后缀。

## 测试

```sh
bash tools/test.sh
```

覆盖包布局与文件权限、Makefile 的 include 时序、卸载时删除配置文件并注销登录会话的行为、后端 helper 行为与全部 34 个方法、五个前端页面、灯光服务的分类与 UCI 迁移、系统菜单与 ACL 定义、翻译目录一致性，并对实际构建出的 `.apk` 做解包校验。

## 许可证

GPL-3.0-only，详见 [LICENSE](LICENSE)。
