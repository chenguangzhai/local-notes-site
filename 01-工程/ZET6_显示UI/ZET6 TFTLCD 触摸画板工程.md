---
type: 参考
tags:
  - 参考工程
  - STM32
  - 显示
  - 触摸屏
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F103ZET6\TFTLCD
---

# ZET6 TFTLCD 触摸画板工程

## 干了什么

`HAL/STM32F103ZET6/TFTLCD/`：正点原子风格的 **TFTLCD 显示 + 电容触摸画板**。主循环扫描触摸点，在屏上画彩色轨迹；右上角 "RST" 区域点一下清屏。

## 用到的东西

- **FSMC 接口 LCD 驱动**（`Hardware/TFTLCD/SHOW/lcd.c`）：一份代码支持多 IC——ILI9341 / NT35310 / NT35510 / SSD1963 / ST7789 / ST7796 / ILI9806，按 `lcddev.id` 分支
- **电容触摸**：GT9xxx（GT9147/GT911）+ FT5206 双驱动（`TOUCH/`），`tp_dev` 结构体统一 scan/init 接口；`lcddev.id == 0X1018` 的屏支持 10 点触控
- **24CXX EEPROM**（软件 I2C `myiic.c`）：`tp_save_adjust_data()` 把触摸校准参数存进去，掉电不丢
- 画板逻辑：10 个触摸点各配一色（`POINT_COLOR_TBL`），`lcd_draw_bline` Bresenham 粗线连接前后两点
- 按键（`KEY/`）、LED、Buzz、Delay（滴答延时库）

## 值得留意的点

- 这是 [[外设 Demo 合集]] 里 C8T6 `LCD/` demo（8080 并口）的 ZET6 进阶版：从「显示练习」升级为「驱动包 + 触摸 + 校准持久化」
- `tp_adjust()` 五点校准流程 + EEPROM 回读，是后面 LVGL 工程触摸能直接用的基础
- 后续三个 LVGL 工程（见 [[ZET6 LVGL 移植与 GUI Guider 工程]]）原样复用本工程的 `TFTLCD/` 驱动包

## 相关

- [[STM32F103ZET6 工程总览]] · [[外设 Demo 合集]] · [[ZET6 LVGL 移植与 GUI Guider 工程]]
