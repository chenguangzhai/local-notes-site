---
type: 参考
tags:
  - 参考工程
  - STM32
  - LoRa
  - WiFi
created: 2026-11-19
source:
  - D:\All_projects\STM32_Project\HAL\STM32F103C8T6\LORA
  - D:\All_projects\STM32_Project\HAL\STM32F103C8T6\ESP01S
---

# LORA 与 ESP01S 无线上报工程

两个「同一套采集代码 + 不同无线链路」的中间迭代版本，夹在 [[环境传感器显示系列 ADC-DC01-RS485]]（纯本地显示）与 [[Environment_Collect 环境采集工程]]（采集端定型）之间。

## LORA 工程

`HAL/STM32F103C8T6/LORA/`：**采集 + LoRa 透传上报节点**（无显示）。

- 采集量：PM2.5、AHT20 温湿度、BMP280 温度/气压/海拔、风速风向（ADC）、BH1750 光照
- TIM2 中断置 `Read_DataFlag` → 主循环 `Read_Data()` + `LORA_Data_Send()`
- `LORA_Send()`：printf 风格可变参数，前 3 字节固定为目标地址高/低 + 信道（E32 类透传模组寻址方式），载荷 `vsnprintf` 格式化后经 **USART2** 发出
- `Hardware/`：ADC / AHT20_BMP280 / BH1750 / DC01 / Key / LED / LORA / menu

## ESP01S 工程

`HAL/STM32F103C8T6/ESP01S/`：**采集 + LCD 本地显示 + ESP8266 初始化框架**。

- 主循环 `ESP8266_Loop()` + 各传感器读数刷 LCD（PM2.5/温湿度/气压/风速风向）
- `Hardware/`：ADC / AHT20_BMP280 / DC01 / **ESP8266** / Key / LCD / LED / UART
- 是 WiFi 上云链路的前身，最终演进为 [[C8T6_WIFI_Damo 风速风向WiFi工程]]

## 相关

- [[STM32F103C8T6 工程总览]] · [[Environment_Collect 环境采集工程]] · [[ESP8266 AT 状态机]]