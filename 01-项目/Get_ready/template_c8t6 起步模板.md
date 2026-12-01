---
type: 模块
tags:
  - STM32
  - 模板
  - 备赛
created: 2026-11-19
source: D:\All_projects\Get_ready\All_Demo\template_c8t6
---

# template_c8t6 起步模板

`All_Demo/template_c8t6`：为「比赛现场发陌生底板」准备的起步工程，目标是压低把新板子变成可用环境的时间成本。11-17 建立，11-18 补外设。

## 设计原则

1. **引脚单一真相源**：引脚配置全部由 CubeMX（`.ioc`）生成，`board_config.h` 只保留极性说明——消除「两套引脚定义互相打架」。
2. **不猜引脚、可探测**：任何代码不许假定任务书引脚成立，见 [[备赛要点与引脚约束]]。
3. 模板只留必要外设，其余按需加。

## 当前内容（截至 2026-11-18）

- 基础：RCC/SYS/USART1/USART2/DMA/NVIC，运行灯
- 人机界面：按键（含 `key_selftest()`）、OLED（软件 I2C，复用 [[C8T6_WIFI_Damo 参考工程]] 的 OLED 模块）
- 采集：ADC 旋钮（单路 PA0；原计划双旋钮的 PC3 在 LQFP48 上不存在，已删）
- 通信：网络层接回 main（[[ESP8266 AT 状态机]] 链路）
- 蜂鸣器：**PB9 → PA4**（PB9 与 OLED SDA 冲突，让位）

## 已知风险 / 遗留

- `.ioc` 有手改内容，尚未用 CubeMX 打开验证，存在重新生成被冲掉的风险
- USART3 与 ADC1 多通道未加
- `key_selftest()` 还挂在 main 的 USER CODE 区（违反「USER CODE 区留空」约定，待挪走）
- 模板未上机验证

## 相关

- [[Get_ready 项目总览]] · [[Get_ready 修改日志]] · [[UART 串口 DMA 工程]]
- [[ZET6 Boot_Loader IAP 升级系统]]（BSP 分层思路的延续）
