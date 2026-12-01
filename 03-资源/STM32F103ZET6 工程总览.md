---
type: MOC
tags:
  - MOC
  - STM32
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F103ZET6
---

# STM32F103ZET6 工程总览

`D:\All_projects\STM32_Project\HAL\STM32F103ZET6\` 共 7 个工程（2026-11-19 扫描）。与 [[STM32F103C8T6 工程总览]] 的传感器采集线不同，ZET6 侧是**显示/UI 演进线 + IAP 升级完成态**：

## 主线一：显示与 UI 演进

1. [[ZET6 TFTLCD 触摸画板工程]] —— FSMC 多 IC LCD 驱动 + 电容触摸，多点画板 + 校准存 EEPROM
2. [[ZET6 LVGL 移植与 GUI Guider 工程]] —— LVGL v8.3 移植（LVGL）→ NXP GUI Guider 生成界面（MYLVGL / MYTFTLCD）

## 主线二：IAP/OTA

- [[ZET6 Boot_Loader IAP 升级系统]] —— 串口 OTA bootloader 完成态：App 有效性判断、升级窗口、2KB 攒页写入、七步跳转清理；配套 `Tools/SerialAssist` 上位机（SWD 复位 + 落盘对账），已真机跑通全自动 OTA；与 [[Boot_Loader 分层模板]]（C8T6 只练了分层结构）互为对照

## 基础练习

- `BUZZLED/`：LED_Turn 500ms 翻转 + Buzz 驱动，GPIO 起步
- `Printf/`：USART1 printf 重定向（`_write` syscall 实现），打印 "System Start!"

## 共性

- 芯片为 F103ZET6 大容量（512KB Flash / 64KB RAM，Flash 页 2KB），启动文件 `startup_stm32f103xe.s`
- 显示工程统一走 FSMC 接口屏 + `Hardware/TFTLCD` 驱动包（正点原子风格）
- 均为 CubeMX `.ioc` + CMake + EIDE 构建

## 相关

- [[STM32F103C8T6 工程总览]]（姊妹目录）· [[外设 Demo 合集]]（其中 LCD demo 是这条显示线的前身）
- [[STM32F407VET6 工程总览]]（F407 姊妹目录：显示线在此升级为气象宿主机大屏）
