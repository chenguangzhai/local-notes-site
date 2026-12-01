---
type: 工程
tags:
  - STM32
  - STM32F103C8T6
  - LoRa
  - 传感器
  - 气象监测
created: 2026-12-01
source: D:\All_projects\项目\气象监测系统\代码\Environment_Collect
---

# 气象监测 Environment_Collect 采集端工程（项目版）

气象监测系统的**采集节点**：STM32F103C8T6 裸机 + HAL，五类传感器每秒采集一次，经 LoRa 以 ASCII 帧发往宿主机 [[气象监测 Environment_Display 显示端工程（项目版）]]。与库内 HAL 旧工程 [[Environment_Collect 环境采集工程]] 同源（本笔记按 2026-12-01 项目目录源码撰写，差异未逐项比对）。

## 硬件与时钟

- HSE 8MHz × PLL9 = 72MHz（`main.c` SystemClock_Config），ADC 时钟 PCLK2/6 = 12MHz
- CubeMX `Collect.ioc` + CMake + EIDE 构建；`build/Release` 产物名仍为 `C8T6_WIFI_Damo.elf`，说明工程由 WiFi 版复制改名而来
- 串口：USART1 = 115200 日志（printf）；USART2 = 9600 LoRa；USART3 = 9600 DC01 粉尘（单字节中断接收，`DC01_IT_Loop` 后重新挂 `HAL_UART_Receive_IT`）
- I2C1：AHT20 + BMP280 + BH1750；ADC1/ADC2：风速/风向（`MYADC.C`，上电先 `HAL_ADCEx_Calibration_Start` 校准）

## 调度：TIM2 1ms 中断 + 主循环标志

TIM2 PSC=71、ARR=999 → 1ms 中断（`tim.c`），回调里（`stm32f1xx_it.c`）：

- `Key_Tick()` 每 1ms 按键扫描
- 计满 1000（1s）置 `Read_DataFlag`
- 计满 3000（3s）置 `Up_DataFlag`——**本工程从未消费该标志**，属遗留代码

主循环只做一件事：`Read_DataFlag` 置位 → `Read_Data()` 读全部传感器 → `LORA_Data_Send()` 发帧 → 清标志。`menu.c`/`free_menu.c` 的 OLED 菜单代码整体被注释（`menu.h` 全文注释），本版本无本地显示。

## 传感器与换算（LORA.c / MYADC.C）

| 量 | 来源 | 说明 |
| ---- | ---- | ---- |
| 温度 | AHT20 + BMP280 | 两者读数取平均：`temp = (AHT20_T + BMP280_T)/2` |
| 湿度 | AHT20 | 浮点 %RH |
| PM2.5 | DC01（USART3） | `DC01_Get_PM2_5()`，整数 μg/m³ |
| 海拔 | BMP280 | `BMP280_ReadAltitude()`，米 |
| 风速 | ADC1 | 4-20mA 变送器经 250Ω 采样：`voltage/250*1000` 得 mA，`(mA-4)*1.875` 得 m/s |
| 风向 | ADC2 | `adc/3200*5` 折算 0-5V，按 8 段电压区间映射枚举（北 0 → 西北 7） |
| 光照 | BH1750（I2C1） | `BH1750_ReadData()`，lux；驱动细节见 [[BH1750 光照驱动]] |

ADC 读数失败时返回上一次缓存值（`Get_ADC1/2` 的 `ADC_OLD_Value` 兜底）。

## LoRa 发送协议（LORA.c / LORA.h）

- `LORA_Send()` 为 printf 风格变参封装：前 3 字节定点头 `0xFF 0xFF 0x17`（目标地址 0xFFFF + 信道 23），后接 `vsnprintf` 格式化的正文，`HAL_UART_Transmit` 阻塞发送
- 数据帧（温度/湿度/海拔/风速均 ×100 取整传输，风向为枚举整数，光照/PM2.5 原值）：

```
Temp:%d, Humidity:%d, PM2.5:%d, Altitude:%d, WindSpeed:%d, WindDir:%d, Light:%d\r\n
```

- 上电先发一帧 `"Hello, LORA!\r\n"` 探路
- 串口底座手法与 [[UART 串口 DMA 工程]] 一脉相承；无线链路演进背景见 [[LORA 与 ESP01S 无线上报工程]]

## 留意点（源码可见）

- `net_Flag`/`net_LoopFlag` 在 `main.c` 定义但无人使用，WiFi 版遗留
- 风向折算用 `/3200*5` 而风速用 `/4095*3.3`，两路 ADC 满量程口径不一致，是否为硬件分压差异需配电图确认（⚠️源码未见说明）

## 相关

- [[气象监测 Environment_Display 显示端工程（项目版）]]（LoRa 对端宿主机）
- [[Environment_Collect 环境采集工程]]（HAL 旧工程版）· [[Environment_Collect RTOS 环境采集工程]]（RTOS 重构版）
- [[STM32F103C8T6 工程总览]]（这条采集演进线的索引）