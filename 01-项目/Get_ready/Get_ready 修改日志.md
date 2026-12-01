---
type: 日志
tags:
  - Get_ready
  - 修改日志
created: 2026-11-19
source: D:\All_projects\Get_ready\.workbuddy\memory\
---

# Get_ready 修改日志

整理自 `.workbuddy/memory/YYYY-MM-DD.md` 逐日工作日志（2026-10-29 → 2026-11-18）。风格：决策 + 坑，不抄 diff。项目背景见 [[Get_ready 项目总览]]。

## 2026-10-29 — UART 工程骨架

- 新建 `UART/Hardware/`：`board_config.h`、`uart_port.h/.c`、`modbus_rtu.h/.c`、`retarget.h/.c`，改 `CMakeLists.txt`、`main.c`、链接脚本
- 决策：不用 `HAL_UART_Receive_DMA`，改手动 `HAL_DMA_Init` + `CR3.DMAR` + IDLE 中断，避免 HAL 错误中断风暴；DMA 循环模式手动计算 `pos`；必须开 `UART_IT_ERR` 并清 ORE 标志 → 详见 [[UART 串口 DMA 工程]]
- 坑：CubeMX 重新生成会覆盖 `_Min_Stack_Size`，需改 0x800（CubeMX → Project Manager → Linker Settings）
- 遗留：RS485 方向脚 PA8 为占位；业务口 9600 与 CubeMX 115200 需代码覆盖

## 2026-10-30 — 串口回显与 AT 诊断

- 新增 USART2 数据回显到 USART1；重写 AT 状态机诊断版（`AT_Poll/AT_Wait/AT_RspClear`）
- 决策：回显用 `Uart_Write` 而非 `printf("%s")`，避免二进制 0x00 截断
- 坑：`AT+SAVETRANSLINK=1` 把透传配置写进 Flash，导致后续 AT 无响应；新增 `ESP8266_Unlock()` 发 `+++` 退出透传 → 详见 [[ESP8266 AT 状态机]]
- 遗留：`Uart_Read` 环形缓冲 `wr_total/rd_total` 错位读到旧数据

## 2026-10-31 — MQTT 服务器配置步骤

- V2 表驱动状态机加「设置 MQTT 服务器 IP」：新增 `MQTT_HOST`、`AT_MQTT3`，状态表加参数列 + `snprintf`
- 决策：只做到 `AT+SAVETRANSLINK`，不发 `AT+RST` 进透传，保留 AT 可调试性
- 坑：`SAVETRANSLINK` 写 Flash 当次不生效，需复位才生效

## 2026-11-01 — 目录重组与 CIPSTATUS 检查

- 目录重组为 `ESP8266/1.0/2.0/2.1`（当时以 2.1 为准）；补 `AT+CIPSTATUS` 前置检查，新增 `reject` 列
- 关键教训：`STATUS:5` 是**排除式**判断（5 = 没连上），必须「含 OK 且不含 reject」才算成功
- 坑：透传模式下 AT 全无回应，根因 `on_fail` 只挂在内容不对分支；修法：第 0 步超时直接发 `+++` 逃逸
- `AT_MQTT3` 改为无限重试

## 2026-11-05 — 日志体系与全工程通读

- 建立 `.workbuddy/memory/` 日志体系，固化「改代码即写日志」约定（风格：决策 + 坑、自包含）
- 版本策略更新：3.0 成为主线，2.1 作废
- 纠正认知：[[C8T6_WIFI_Damo 参考工程]] 不是官方 Demo，是用户自己写的风速风向项目
- 发现：`main.c:114` 的 `HAL_TIM_Base_Start_IT(&htim2)` 被注释 → 按键/上报/蜂鸣器节拍全不跑

## 2026-11-06 — 3.0 三层架构重组

- 目录改为 `Application/{App,BSP,Middle}`；`uart_app` 改通道号接口（`UART_LOG/UART_AT`），Middle 层零 HAL 依赖
- 新增 `Board_Millis()`、`board.h/.c` 封装延测定时
- 坑：EIDE 自动推导 include 路径粘连导致找不到 `ESP8266.h`，显式补 `incList` 解决

## 2026-11-07 — 4.0 主线建立（Modbus RTU）

- 新建 `All_Demo/4.0`（3.0 完整拷贝）+ `Application/Middle/Modbus/`，`uart_app` 加 `UART_MB` 通道
- 决策：比赛引脚不确定，不假定传感器挂哪个串口；旧备份的阻塞式 Modbus 会拖垮 MQTT 心跳 → 重写为非阻塞 `Modbus_Poll()`（IDLE 500ms 发请求、300ms 无应答丢一轮）→ 详见 [[Modbus RTU 主站]]
- 新增 `Modbus_SelfTest()` 用任务书四帧校验，区分「代码算错」与「接线/从站故障」
- 晚 21:18 用户拍板：之后所有改动以 4.0 为准

## 2026-11-08 — ESP8266(原3.0) 发布 GitHub

- `3.0` 改名 `ESP8266`，清非工程文件、写 `README.md`、建 git 仓库推 GitHub，串口助手 `AT_Assistant.exe` 走 Release 上传（不进 git 历史）
- 决策（用户推翻 AI 方案）：`WIFI_SSID/WIFI_PASS` 直接写在 `ESP8266.h` 顶部（占位符 `"your-ssid"`），不要 `wifi_secret.h` 那套
- 坑：Git Data API 空仓库不能建 blob，先做 `.gitignore` 种子提交
- 注意：这套工具 4.0 没同步，两线已分叉

## 2026-11-10 — 4.0 转 Modbus 调试

- 4.0 停用 ESP8266/MQTT，USART1 转 Modbus 主站口，新增从站模拟器
- 坑：串口助手识别不到 DAPLink 虚拟串口（Windows 设备名叫「USB 串行设备」），加 VID:PID 识别表解决
- 遗留：SWD 连不上，可能影响烧录

## 2026-11-17 — template_c8t6 起步模板

- 新建 `All_Demo/template_c8t6`：目标是压低「把陌生板子变成可用」的成本
- 决策：引脚以 CubeMX 为单一真相源，`board_config.h` 只留极性，消除两套引脚定义 → 详见 [[template_c8t6 起步模板]]
- 坑：蜂鸣器与 OLED SDA 抢 PB9（见 [[备赛要点与引脚约束]]），最终蜂鸣器挪 PA4

## 2026-11-18 — 模板外设 + CONNACK 13 排查

- 模板加入按键、OLED、ADC 旋钮与采集层；修正 PC3 错误（LQFP48 无 PC3，改单路 PA0）
- 重大排查：MQTT CONNACK 返回码 13（非法码）→ 根因 `Uart_FlushRx()` 只清计数不前移读指针，重连时旧字节污染新帧；修复：`s_rd[ch] = (s_rd[ch] + s_used[ch]) & mask` → 详见 [[ESP8266 AT 状态机]]
- 遗留：`.ioc` 手改未经 CubeMX 打开验证；`MQ_SIM_DATA=1` 传感器仍是模拟值；`key_selftest()` 还挂在 main USER CODE 区

## 相关

- [[Get_ready 项目总览]] · [[备赛要点与引脚约束]]
- 返回：[[首页]]
