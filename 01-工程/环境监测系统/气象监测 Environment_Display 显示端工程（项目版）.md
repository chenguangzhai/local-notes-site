---
type: 工程
tags:
  - STM32
  - STM32F407VET6
  - LVGL
  - ESP8266
  - MQTT
  - LoRa
  - 气象监测
created: 2026-12-01
source: D:\All_projects\项目\气象监测系统\代码\Environment_Display
---

# 气象监测 Environment_Display 显示端工程（项目版）

气象监测系统的**宿主机/显示端**：STM32F407VET6 裸机 + HAL，LoRa 接收 [[气象监测 Environment_Collect 采集端工程（项目版）]] 的 ASCII 帧，LVGL 大屏显示 + 阈值报警，经 ESP8266 MQTT 上云 OneNET 并双向同步阈值。与库内 [[F407 Environment_Display 宿主机工程]] 同源（本笔记按 2026-12-01 项目目录源码撰写，差异未逐项比对）。

## 硬件与时钟

- **HSI 内部振荡器** PLL M=8/N=168/P=2 → 168MHz，无外部晶振（`main.c`）；APB1/4、APB2/2，Flash 5 等待
- CubeMX `Display.ioc` + CMake + EIDE 构建
- 串口：USART1 = 115200 日志；USART2 = 9600 LoRa（DMA 循环接收）；USART3 = 115200 ESP8266（DMA）
- 显示：FSMC 屏（`lcd.c`/`lcd_ex.c`，正点原子风格）+ GT9xxx 电容触摸（I2C1，`tp_dev.init()`）
- **SDIO + FatFs 初始化被注释**（`MX_SDIO_SD_Init`/`MX_FATFS_Init`），`lfs_port.c` 的 LVGL 文件系统驱动也未在 main 注册——本版本存储功能整体未启用，源码保留

## 调度：TIM6 1ms 中断 + main_Loop 状态机

TIM6 每 1ms（`stm32f4xx_it.c`）：`lv_tick_inc(1)`；1s 置 `Read_DataFlag`；蜂鸣器报警时每 200ms `Buzz_Turn()` 翻转（间歇鸣叫）。任务轮转按联网状态分三档：

| 状态 | main_Loop 轮转 | 其他 |
| ---- | ---- | ---- |
| WiFi 开关开且未上线 | 锁定 2（一直连云） | 每 1s 置 `ESP_ReadLoop` 重挂 DMA |
| 已上线（net_Flag=1） | 每 300ms 0→1→2 轮转 | 每 2s 置 `Up_DataFlag` 上报 |
| WiFi 关 | 每 300ms 0→1 轮转（只 UI+报警） | — |

主循环三个任务（`main.c`）：0 = `UI_LOOP()` 刷屏；1 = `Check_Thresholds()` 阈值报警；2 = `ESP8266_Loop()` + `lvgl_Setvalue()` 云端循环。`main_Loop != 2` 时才消费 `Read_DataFlag` → `LORA_Loop()` 收帧、`Up_DataFlag` → `event_reporting()` 上报，避免与云端串口处理互踩。

## LoRa 接收（LORA.c）

- 变长接收手法：读 DMA `NDTR` 递减计数 → `HAL_Delay(30)` 后再读，两次相等判定一帧收完（与 [[UART 串口 DMA 工程]] 同一套打法）
- `sscanf` 按固定字段顺序解析 7 项（`Temp:… Light:…`），全部字段命中才入库；解析后 `LORA_RecvMode()` 清 NDTR 重挂 DMA
- 数据以 ×100 整数保存（温度/湿度/海拔/风速），显示时 `/100` 与 `%100` 拆整数小数位

## UI 与阈值（Data.c，GUI Guider 生成界面）

- 界面：LVGL v8.3 + NXP GUI Guider（`src/generated`），思源宋体 16/35/40 号；主屏显示温湿度/PM2.5/海拔/风速表盘/风向/光照，设置屏 5 个滑条调阈值 + 蜂鸣器开关 + WiFi 开关
- `menu_Show()`：刷新全部标签，风速按区间映射 0-8 级风；**滑条值每轮读回阈值变量**（本地拖动即改阈值）
- 默认阈值：温度 35℃、湿度 70%、PM2.5 100μg/m³、风速 30m/s、光照 100lx；`Check_Thresholds()` 任一超标且蜂鸣器开关开 → `BuzzSound_State=1`（中断里 200ms 翻转鸣叫）
- WiFi 三态屏切换：设置屏 → 连接中屏 → 上线成功屏（`main.c` 里按 `Set_WiFi`/`net_Flag` 切 HIDDEN 标志）

## ESP8266 上云（esp8266.c + Paho MQTT + cJSON）

- 配网：`enterAirkiss()` 走 AT 指令（STA 模式 + 自动连 AP + `CWJAP` 写死 SSID/密码⚠️凭据在源码中，笔记不录）；`SetMQTTIP()` 用 `AT+SAVETRANSLINK` 建到 `mqtts.heclouds.com:1883` 的 TCP 透传
- 上线状态机 `onLineLoop()`：NC → `Mqtt_connect()`（OneNET token 鉴权，产品/设备名见源码）→ 收 CONNACK 订阅 `$sys/{产品}/{设备}/thing/property/post` 与 `…/set` 两主题 → 收 SUBACK 置 `net_Flag=1`
- 上报：`event_reporting()` 组 13 项属性（7 项传感数据 + 蜂鸣器开关 + 5 项阈值）→ cJSON 组包 → PUBLISH 到 post 主题，每 2s 一次
- 下发：`mqttMsgprocess()` 反序列化，PUBLISH → `handle_publish()` → `ReadData_Analysis()` 用 cJSON 从 `params` 提取 5 项阈值 + 蜂鸣器开关，实现**云端改阈值、设备端同步**；QoS1 回 PUBACK
- AT 状态机的前身沉淀见 [[ESP8266 AT 状态机]]

## 留意点（源码可见）

- `CJSON_Analysis()` 里 `printf("Updated %s = %d", str, (int)User_Flag)` 打印的是**指针值**而非 `*User_Flag`，日志失真（不影响功能）
- `ESP8266_GetDataFlag()` 用 `sizeof(ESP_RECV) == ESPReadDataLen` 判断，恒为编译期常量比较，实际只等价于 `!net_Flag`，疑似本想判缓冲区是否有数据
- 阈值判断全部是 `>=` 单向超标报警，光照也是"越亮越报警"，语义上更像演示而非气象告警常理（定性判断）

## 相关

- [[气象监测 Environment_Collect 采集端工程（项目版）]]（LoRa 对端采集节点）
- [[F407 Environment_Display 宿主机工程]]（HAL 旧工程版）· [[STM32F407VET6 工程总览]]（宿主机演进线索引）
- [[ZET6 LVGL 移植与 GUI Guider 工程]]（同工作流的 ZET6 前身）· [[C8T6_WIFI_Damo 风速风向WiFi工程]]（同一套 OneNET+MQTT 打法）