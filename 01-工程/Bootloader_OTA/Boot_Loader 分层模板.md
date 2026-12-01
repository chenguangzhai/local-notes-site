---
type: 参考
tags:
  - 参考工程
  - STM32
  - 工程模板
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6\Boot_Loader
---

# Boot_Loader 分层模板

`HAL/STM32F103C8T6/Boot_Loader/`：名为 Bootloader，实际是**分层工程结构练习**——内含 `Boot_Loader/` 与 `Recieve/` 两个工程，都采用 `Application(App/BSP/Middle)` 三层目录，IAP 跳转/Flash 升级逻辑**尚未实现**（boot 侧主循环只有 `Led_Fan()`）。

## 真正有价值的：`Application/BSP/board.c`

- **DWT 周期计数器微秒延时**：`CoreDebug->DEMCR |= TRCENA` 后使能 `DWT->CYCCNT`，不占定时器不占引脚；无符号减法比较，CYCCNT 回绕（约 59s @72MHz）不死循环
- `Board_Millis()` 节拍抽象：现用 HAL SysTick，注释明确「换节拍源只改这一个函数」，并提醒调用方用差值法判断（49.7 天回绕）

## 值得留意的点

- 想做真正的串口 IAP，这份代码帮不上，但 board.c 的 DWT 延时和分层目录约定可直接搬进新工程
- 比 [[template_c8t6 起步模板]] 更早的分层尝试；后续模板已吸收 BSP 思路

## 相关

- [[STM32F103C8T6 工程总览]] · [[template_c8t6 起步模板]]
- [[ZET6 Boot_Loader IAP 升级系统]]（ZET6 完成态：同一套分层骨架上真正实现了 IAP 跳转与串口升级）