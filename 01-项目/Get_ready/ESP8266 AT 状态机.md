---
type: 模块
tags:
  - ESP8266
  - AT指令
  - MQTT
created: 2026-11-19
source: D:\All_projects\Get_ready\All_Demo
---

# ESP8266 AT 状态机

`All_Demo/1.0 → 2.0 → 2.1 → ESP8266(原3.0)` 的网络层演进主线：ESP-01S + AT 指令连 MQTT。版本策略见 [[Get_ready 项目总览]]。

## 版本演进

| 版本 | 实现 |
|---|---|
| 1.0 | 阻塞式 AT：`ESP8266_Loop()` 里 `HAL_Delay` 轮询等回应，仅存档 |
| 2.0 | 表驱动状态机：AT 步骤做成状态表，`AT_Poll/AT_Wait/AT_RspClear` |
| 2.1 | 2.0 + `AT+CIPSTATUS` 前置检查 + `reject` 列 + `AT_MQTT3` 无限重试 |
| 3.0/ESP8266 | 三层架构重写版，已发布 GitHub 公开仓库（含串口助手工具） |

## 关键经验

1. **`AT+SAVETRANSLINK=1` 会把透传配置写进 Flash**：下次上电直接进透传，AT 全无回应。调试时若卡死，发 `+++`（`ESP8266_Unlock()`）退出透传。且该命令当次不生效，需复位。
2. **`AT+CIPSTATUS` 的 `STATUS:5` 是排除式判断**：5 = 未连接。成功条件必须是「含 OK 且不含 reject 串」，别把例程里的判断方向抄反（11-01 教训）。
3. **`on_fail` 要挂在超时分支**：透传模式下所有 AT 都超时，只在「内容不对」分支挂逃逸逻辑等于没挂。修法：第 0 步超时直接发 `+++`。
4. **CONNACK 返回码 13 = 非法码**：不是服务器拒绝，是字节流被旧数据污染。根因在 [[UART 串口 DMA 工程]] 的 `Uart_FlushRx()` 读指针不前移（11-18 修复）。
5. 设计口径（用户定）：状态机只走到 `AT+SAVETRANSLINK`，不自动 `AT+RST` 进透传，保留 AT 可调试性；WiFi 凭据直接写 `ESP8266.h` 顶部占位符，**不要**另抽 secret 头文件（11-08 用户推翻 AI 方案）。

## 相关

- 逐日记录：[[Get_ready 修改日志]]
- 参考实现（用户旧作）：[[C8T6_WIFI_Damo 参考工程]]
- 4.0 已停用此链路转 [[Modbus RTU 主站]]
- 实战应用（旧式阻塞版）：[[F407 Environment_Display 宿主机工程]] 的 `esp8266.c`
