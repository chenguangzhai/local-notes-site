---
type: 参考
tags:
  - 参考工程
  - STM32
  - WiFi
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6\C8T6_WIFI_Damo
---

# C8T6_WIFI_Damo 风速风向WiFi工程

`HAL/STM32F103C8T6/C8T6_WIFI_Damo/`：**环境采集 + ESP01S 上云（OneNET）+ OLED 菜单** 的完整项目，即自己写的「风速风向采集上云」工程的**原始开发目录**（`Get_ready/参考/` 下那份是取用快照，见 [[C8T6_WIFI_Damo 参考工程]]）。

## 干了什么

- 采集 PM2.5 / 温湿度 / 气压海拔 / 风速风向 / 光照，OLED 显示 + 焦点栈式菜单交互
- ESP01S AT 透传 + MQTTPacket + cJSON 连 OneNET 上报
- 七态按键状态机（HOLD/SINGLE/DOUBLE/LONG/REPEAT）驱动菜单

## 用到的外设

- ADC1/2、I2C1、TIM2、USART1/2/3、软件 I2C OLED（PB8/PB9）

## 模块结构

`Hardware/`：ADC / AHT20_BMP280 / BH1750 / DC01 / **ESP8266** / Key / LED / **menu** / **OLED**（八个可复用驱动 + 菜单框架）

## 值得留意的点

- 已知硬伤（阻塞式 `HAL_Delay(30)` 收帧、每轮全屏刷新等）已在 [[C8T6_WIFI_Damo 参考工程]] 逐条记录；网络层重写版见 [[ESP8266 AT 状态机]]，改网络代码以重写版为准
- Key/menu/OLED 驱动已沉淀进 [[template_c8t6 起步模板]]

## 相关

- [[STM32F103C8T6 工程总览]] · [[C8T6_WIFI_Damo 参考工程]] · [[ESP8266 AT 状态机]] · [[Environment_Collect 环境采集工程]]
- [[ZET6 LVGL 移植与 GUI Guider 工程]]（WiFi 状态显示被搬上 LVGL 屏的延续尝试）
- [[F407 Environment_Display 宿主机工程]]（同一 OneNET 账号、同一套 ESP8266+MQTT 打法的 F407 宿主机版）