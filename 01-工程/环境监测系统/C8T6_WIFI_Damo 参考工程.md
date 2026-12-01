---
type: 参考
tags:
  - 参考工程
  - STM32
created: 2026-11-19
source: D:\All_projects\Get_ready\参考\C8T6_WIFI_Damo
---

# C8T6_WIFI_Damo 参考工程

`Get_ready/参考/C8T6_WIFI_Damo/`：**用户自己 2026-10-29 写的风速风向采集项目**（`MYADC.c` 有 `Calculate_Wind_Speed/Direction`），不是大赛官方 Demo（11-05 当面纠正）。放 `参考/` 当驱动库反复取用；**只读，不许修改**。

## 可复用模块（Hardware/ 下八个）

`ADC / AHT20_BMP280 / BH1750 / DC01 / Key / LED / OLED / menu`

值得留的：

- **`Key/Key.c`（161 行）**：七态按键状态机（HOLD/DOWN/UP/SINGLE/DOUBLE/LONG/REPEAT），20ms 分频 + 时间计数，质量超出竞赛平均——**不要重写，只改引脚来源**。已复用到 [[template_c8t6 起步模板]]
- **`menu/`（约 1000 行）**：焦点栈式菜单，思路正确
- **`OLED/`（1445 行）**：已并入 3.0，软件 I2C PB8/PB9

## 网络层（仅作历史参考）

`esp8266.c`（573 行）：ESP01S + AT 透传（`SAVETRANSLINK`）+ MQTTPacket + cJSON 连 OneNET，实机跑通过。**但 `All_Demo` 3.0 的网络层是它的重写版**（表驱动状态机 + 逐步确认），改网络层以 3.0/[[ESP8266 AT 状态机]] 为准，不要回头改这里。

## 已知硬伤（11-05 静态分析；缺陷≠失效，需实测确认）

1. `main.c:114` `HAL_TIM_Base_Start_IT(&htim2)` 被注释 → TIM2 分支里的按键扫描、1s/3s 标志、蜂鸣器节拍全不跑
2. `Read_DataFlag/Up_DataFlag` 业务标志挂在 `menu.c` 下，模块边界乱
3. 引脚硬编码散在各 `.c`；KEY_1/2 低有效、KEY_3/4 高有效，极性不一致写死在 if-else 链
4. `GetRecvBuf()` 用 `HAL_Delay(30)` 轮询等帧，网络层整体阻塞（3.0 已解决）
5. 主循环每轮 `OLED_Clear()+Update()` 全屏刷新，闪烁且耗时
6. `build/` 无 elf/bin，快照没有可用编译产物
7. `ESP_ReadLoop` 置位点在 TIM2 1ms 中断 ×1000，本质是「每秒硬重置的伪环形缓冲」

## 代码风格来源

本工程 `esp8266.c` 的中文函数注释格式（「函    数/参    数/返 回 值」）是全工程统一风格，见 [[Get_ready 项目总览]] 的日志约定。

## 相关

- [[备赛要点与引脚约束]] · [[Get_ready 修改日志]]
