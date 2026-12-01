---
type: MOC
tags:
  - MOC
  - STM32
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F407VET6
---

# STM32F407VET6 工程总览

`D:\All_projects\STM32_Project\HAL\STM32F407VET6\` 共 8 个工程（2026-11-19 扫描）。这条线是**气象监测系统的宿主机/显示端**：与 [[Environment_Collect 环境采集工程]]（C8T6 采集节点）配对——节点用 LoRa 发 ASCII 数据，F407 宿主机接收、LVGL 大屏显示、阈值报警，再经 ESP8266 MQTT 上云 OneNET 并双向同步阈值。

## 主线：宿主机演进

| 工程 | 阶段 | 干了什么 |
| ---- | ---- | ---- |
| `TFTLCD/` | UI 起步 | LVGL v8.3 移植 + GUI Guider 双屏 demo（按钮 + wifi 图标切换），思源宋体 16/64 号 |
| `Flash/` | 存储练习 | W25Q128（SPI1）+ LittleFS 挂载 + 注册 LVGL 文件系统，见 [[F407 Flash W25Q128 LittleFS 工程]] |
| `UI/` | UI 调试版 | 全套硬件（LoRa/ESP8266/蜂鸣器）都在，但主循环状态机被注释，只跑 `UI_LOOP()` |
| `UI2/` | 状态机版 | 启用 `main_Loop` 状态机：UI 刷新 / 阈值报警 / ESP8266 云端循环 + LoRa 接收 + 属性上报 |
| `Environment_Display/` | **定型版** | 同 UI2 结构，见 [[F407 Environment_Display 宿主机工程]] |
| `WIFI/` | SD 卡版 | 启用 SDIO + FatFs 挂载 + `lv_sd_fs_init()`（LVGL 盘符 `0:`），主循环 `Equipment_loop()` |
| `WIFI(AP)/` | AP 配网实验 | ESP8266 切 AP 模式：`CWSAP` 开热点「气象监测系统」（无密码）+ DHCP + `CIPSERVER:80`，自建配网入口，其余功能全注释 |

- `111/`：空模板（仅 GPIO 初始化，HSI PLL 168MHz）

## 共性

- 芯片 F407VET6，**时钟用 HSI 内部振荡器**（PLL M=8/N=168/P=2 → 168MHz），无外部晶振配置
- 显示统一 FSMC 屏 + GT9xxx 电容触摸（`Hardware/TFTLCD`，正点原子风格），TIM6 中断驱动触摸扫描
- UI 全部由 NXP GUI Guider 生成（`TFTLCD/src/generated`），手写逻辑在 `Data.c` / `events_init.c`
- ESP8266 走 USART3 DMA、LoRa 走 USART2 DMA，同一套「NDTR 读计数 + 30ms 稳定判断」的变长接收手法
- 均为 CubeMX `.ioc` + CMake + EIDE 构建

## 相关

- [[Environment_Collect 环境采集工程]]（LoRa 对端采集节点）· [[C8T6_WIFI_Damo 风速风向WiFi工程]]（同一套 OneNET + ESP8266 MQTT 打法）
- [[ZET6 LVGL 移植与 GUI Guider 工程]]（同工作流的 ZET6 前身）· [[ESP8266 AT 状态机]]
- [[STM32F103C8T6 工程总览]] · [[STM32F103ZET6 工程总览]]（姊妹目录）
