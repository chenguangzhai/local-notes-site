---
type: 参考
tags:
  - 参考工程
  - STM32
  - 外设
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6
---

# 外设 Demo 合集

`HAL/STM32F103C8T6/` 下的单外设学习 demo，逐个驱动练手用。合并为一篇，避免碎片笔记。

| 工程 | 内容 | 备注 |
| ---- | ---- | ---- |
| `OLED/` | SSD1306 字符/数字/图片显示 | **软件 I2C**（SCL/SDA 为普通 GPIO，非外设 I2C），后续所有工程的 OLED 驱动源头 |
| `IIC/` | 硬件 I2C1（PB6/PB7）读 AHT20+BMP280，OLED 显示 | 硬件 I2C 与软件 I2C 的对照实验 |
| `Key/` | 按键状态机验证 | TIM2 中断扫描 + `Key_Check(KEY_1, KEY_HOLD)` 七态机，即 [[C8T6_WIFI_Damo 参考工程]] 里那套 Key 驱动的雏形 |
| `LCD/` | 中景园 TFTLCD 8080 并口显示 | 文字/整数/浮点/图片，`LCD_modeoff` |
| `C8T6_Screen/` | 同 LCD demo | 仅 `LCD_modeon`（显示模式/取反参数）不同，可视为重复 |
| `UART/` | `Serial_Printf()` 串口格式化输出 | USART1 PA9/PA10，printf 重定向练习；DMA 版见 [[UART 串口 DMA 工程]] |
| `1/` | 空模板 | ⚠️ .ioc 目标芯片实为 **F103ZET6**（startup 也是 xe），放在 C8T6 目录下易误导，仅作最小工程骨架 |
| `new/` | 空模板 | CubeMX 生成后未写任何用户代码，无价值 |

## 相关

- [[STM32F103C8T6 工程总览]] · [[BH1750 光照驱动]]
- [[STM32F103C8T6_RTOS 工程总览]]（Key/OLED/LED 驱动在 RTOS 示例工程中复用）
- [[ZET6 TFTLCD 触摸画板工程]]（LCD demo 在 ZET6 上进化为 FSMC 电容触摸画板）