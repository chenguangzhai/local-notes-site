---
type: 项目MOC
tags:
  - STM32
  - 备赛
  - Get_ready
created: 2026-11-19
source: D:\All_projects\Get_ready
---

# Get_ready 项目总览

备赛工程库：第七/八届广西大学生人工智能设计大赛 · 物联网设计应用技能竞赛。决赛现场 4 小时，嵌入式 50 分 + 应用软件 50 分，智慧农业 + 图书管理场景。

## 硬件平台

- MCU：STM32F103C8T6（LQFP48，注意 [[备赛要点与引脚约束|PC0~PC12 不存在]]）
- WiFi：ESP-01S（AT 固件），走 USART2
- 显示：OLED（软件 I2C，PB8/PB9）
- 串口：USART1 = 日志，USART2 = ESP8266，RX 用 DMA 环形缓冲 + IDLE 中断
- 传感器：Modbus RTU 温湿度/光照（见 [[Modbus RTU 主站]]）、[[BH1750 光照驱动]]（未并入主工程）

## 目录结构

| 目录 | 内容 | 笔记 |
| --- | --- | --- |
| `UART/` | 串口 DMA 驱动验证工程（EIDE/CMake） | [[UART 串口 DMA 工程]] |
| `All_Demo/` | 主工程，版本目录并存 | [[ESP8266 AT 状态机]]、[[Modbus RTU 主站]] |
| `All_Demo/template_c8t6/` | 起步模板 | [[template_c8t6 起步模板]] |
| `BH1750/` | 光照驱动源码 | [[BH1750 光照驱动]] |
| `参考/` | 只读资料区（只能看不许改） | [[C8T6_WIFI_Damo 参考工程]] |
| `.workbuddy/memory/` | 逐日修改日志（原始记录） | [[Get_ready 修改日志]] |

## 版本策略（2026-11-08 后口径）

| 版本 | 定位 |
|---|---|
| `1.0` | 老阻塞式 AT 写法，仅存档 |
| `2.0` | 表驱动版快照 |
| `2.1` | 中间态：表驱动 + CIPSTATUS 检查，已不是主线 |
| `ESP8266`（原 `3.0`） | 已建独立 git 仓库、发布 GitHub 公开版 |
| `4.0` | **当前主线**：3.0 拷贝 + 非阻塞 Modbus RTU 主站 |

注意：4.0 和 ESP8266(原3.0) **已分叉**（串口助手只在 ESP8266 里）。

## 导航

- 全部改动历史：[[Get_ready 修改日志]]
- 引脚与协议硬约束：[[备赛要点与引脚约束]]
- 返回：[[首页]]
