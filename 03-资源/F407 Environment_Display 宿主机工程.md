---
type: 参考
tags:
  - 参考工程
  - STM32
  - LVGL
  - MQTT
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F407VET6\Environment_Display
---

# F407 Environment_Display 宿主机工程

## 干了什么

`HAL/STM32F407VET6/Environment_Display/`：**气象监测系统的宿主机定型版**。接收 [[Environment_Collect 环境采集工程]]（C8T6 节点）经 LoRa 上报的七类环境数据，在 FSMC 触摸屏上用 LVGL 大屏显示，支持五路阈值滑条设置 + 蜂鸣器报警，并经 ESP8266 把 13 项属性上报 OneNET，同时接收云端下发的阈值/开关设置。同目录 `UI2/` 是它的状态机加强前身，`UI/` 是纯 UI 调试版。

## 数据链路

1. **LoRa 接收**（`LORA.c`，USART2 DMA 100B）：ASCII 协议 `Temp:%d, Humidity:%d, PM2.5:%d, Altitude:%d, WindSpeed:%d, WindDir:%d, Light:%d`，`sscanf` 一次解析 7 字段；温度/湿度/海拔/风速均为 ×100 整数定点
2. **主循环状态机** `main_Loop`：`0`=UI_LOOP 刷新显示；`1`=Check_Thresholds 阈值比对→蜂鸣器；`2`=ESP8266_Loop + `lvgl_Setvalue`（云端同步）
3. **上云**（`esp8266.c`）：`event_reporting()` 组 13 个 `PropertyData`（7 数据 + 5 阈值 + 蜂鸣器开关）→ cJSON 拼 `$sys/{产品}/{设备}/thing/property/post` JSON（id 用 HAL_GetTick）→ paho MQTTPacket 序列化 PUBLISH（QoS1）
4. **下行**：订阅 `property/post` 与 `property/set` 两个主题，`handle_publish` 反序列化 → `CJSON_Analysis` 逐字段更新阈值与蜂鸣器开关

## 关键模块

- **`Data.c`**：全局数据 + 五个阈值（温 35/湿 70/PM2.5 100/风速 30/光照 100）；`menu_Show` 负责刷屏（风向枚举→中文八方位、风速→风力等级表、lv_meter 表盘）；`lvgl_Setvalue` 把阈值推回滑条并按 `net_Flag` 切换 WIFI_ON/OFF/OK 图标
- **`esp8266.c`**：AT 状态机 `esp_enterAirkiss`（1=配网 CWMODE/CWAUTOCONN/CWJAP，3=查 CIPSTATUS→SAVETRANSLINK 透传 MQTT，0=进 MQTT）；`onLineLoop` 三步上线 NC→CONNECT→SUBSCRIBE→`net_Flag=1`；与 [[ESP8266 AT 状态机]] 同源手法，OneNET 产品/设备与 [[C8T6_WIFI_Damo 风速风向WiFi工程]] 同账号
- **GUI Guider UI**（`TFTLCD/src/generated`）：单主屏 + 五个阈值弹窗面板 + 设置面板（`sw_1` 蜂鸣器开关、`sw_2` WiFi 开关）+ WIFI_LOOP/WIFI_OK 过渡屏；`events_init.c` 全是面板显隐切换；思源宋体 16/35/40 号
- **变长 DMA 接收**：`GetRecvBuf`/`LORA_GetRecvBuf` 读 NDTR 计数、延时 30ms 再读一次确认接收完毕——ESP8266 与 LoRa 两路共用同一套手法

## 值得留意的点

- SDIO + FatFs 在 `.ioc` 里配了但 main 中注释掉（`MX_SDIO_SD_Init`/`MX_FATFS_Init`），SD 卡路线分流去了 `WIFI/` 工程；`Hardware/Littlefs/lfs_port.c` 名字误导，实际是 **SD 卡 FatFs → LVGL 文件驱动**（盘符 `0:`），真正的 LittleFS 在 [[F407 Flash W25Q128 LittleFS 工程]]
- `ESP8266_GetDataFlag()` 语义反直觉：返回 0 才表示「缓冲满/有数据」，main 里靠它决定先跑 LoRa 还是 ESP8266
- 报警判断在 `Check_Thresholds` 里是「≥阈值即报警」，光照也是越强越报（语义更像演示）
- 时钟走 HSI（无外晶振），USART1 调试打印、USART2 LoRa、USART3 ESP8266

## 相关

- [[STM32F407VET6 工程总览]] · [[Environment_Collect 环境采集工程]]（LoRa 对端节点）· [[C8T6_WIFI_Damo 风速风向WiFi工程]]（同一云端打法）
- [[ESP8266 AT 状态机]] · [[ZET6 LVGL 移植与 GUI Guider 工程]]（同 UI 工作流）
