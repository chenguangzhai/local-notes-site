---
type: 参考
tags:
  - 参考工程
  - STM32
  - LVGL
  - GUI
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F103ZET6
---

# ZET6 LVGL 移植与 GUI Guider 工程

## 干了什么

`HAL/STM32F103ZET6/` 下的三个递进工程，共用同一套 [[ZET6 TFTLCD 触摸画板工程]] 的 `TFTLCD/` 驱动包（FSMC 屏 + GT9xxx 触摸）：

| 工程 | 阶段 | 内容 |
| ---- | ---- | ---- |
| `LVGL/` | 移植 + 手写 demo | LVGL v8.3 跑通，按钮点击计数 + 标签对齐示例 |
| `MYLVGL/` | GUI Guider 界面 | NXP GUI Guider 生成 UI（`Hardware/Intermediate/`）：WIFI_ON/OFF 图标切换，模拟 WiFi 状态显示 |
| `MYTFTLCD/` | GUI Guider 进阶 | 生成代码在 `Hardware/TFTLCD/src/`：按钮 + wifi 图标，双屏（screen / screen_1），带思源宋体中文字库（16/64 号） |

## 用到的东西

- **LVGL v8.3**，移植层直接用官方 `examples/porting/lv_port_disp.c` / `lv_port_indev.c` 模板
- 初始化序列（三个工程一致）：`delay_init(72)` → `lcd_init(1)`（横屏）→ `tp_dev.init()` → `lv_init()` → `lv_port_disp_init()` / `lv_port_indev_init()` → `setup_ui(&guider_ui)` + `events_init(&guider_ui)`
- **TIM6 中断驱动触摸扫描**（`LVGL` / `MYLVGL`），主循环 `lv_timer_handler()` / `lv_task_handler()`
- USART1 调试串口、FSMC（`MX_FSMC_Init`）

## 值得留意的点

- `LVGL/` 里的 `myBtn_event` 是标准事件回调范式：`lv_event_get_target` → 取子对象 label → `lv_label_set_text_fmt` 更新计数，学 LVGL 事件机制的最小完整例子
- `MYLVGL/main.c` 留了注释掉的 `WIFI_Updata_Image()`：按 `WIFI_Sereen` 标志显隐 ON/OFF 图标——这是把 C8T6 WiFi 工程的状态显示搬到屏上的尝试痕迹
- 两个 GUI Guider 工程的生成目录名不同（`Intermediate` vs `TFTLCD/src`），MYLVGL 无中文字库、MYTFTLCD 有，后者是定型版
- GUI Guider 生成代码与手写逻辑的边界在 `custom.c` / `events_init.c`，重新导出界面时只覆盖 `generated/`

## 相关

- [[ZET6 TFTLCD 触摸画板工程]]（驱动底座）· [[STM32F103ZET6 工程总览]] · [[C8T6_WIFI_Damo 风速风向WiFi工程]]（WiFi 状态上屏的思路来源）
- [[STM32F407VET6 工程总览]]（同一 LVGL + GUI Guider 工作流在 F407 上的延续）
