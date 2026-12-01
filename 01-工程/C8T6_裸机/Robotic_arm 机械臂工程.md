---
type: 参考
tags:
  - 参考工程
  - STM32
  - 机械臂
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F103C8T6\Robotic_arm
---

# Robotic_arm 机械臂工程

`HAL/STM32F103C8T6/Robotic_arm/`：**四轴（6 路舵机）机械臂完整项目**，本目录里完成度最高的工程，已迭代到 3.0。仓库根目录即 3.0 代码，`archive/1.0/`、`archive/2.0/` 是历史版本，`docs/工程开发总结.md` 与 `docs/开发总结.md` 有完整设计文档（含公式推导与踩坑记录）。

## 干了什么

- 三连杆**逆运动学**解算，笛卡尔坐标指令 → 6 路舵机角度
- 三种控制入口：本地按键（KEY1~4 舵机标定模式：选舵机/调角度/复位）、串口指令协议（上位机/网页，含姿态可视化）、示教回放
- 3.0 新增：**关节空间示教/回放** + **梯形加减速**曲线
- OLED 实时显示当前舵机与角度；上电自检回 `READY 3.0`

## 用到的外设

- TIM3/TIM4 PWM（舵机 6 路）、TIM2、USART1 PA9/PA10（指令协议）、DMA 串口接收、GPIO 按键 ×4、软件 I2C OLED

## 模块结构

`Hardware/`：Key / LED / **Motion**（运动学+加减速）/ OLED / **Play**（示教回放）/ **Servo_motor** / UART（协议层）

## 值得留意的点

- 串口协议层、示教回放、梯形加减速都是独立模块，可拆出来复用
- docs 里的踩坑记录（PWM 周期/中位标定、供电抖动）是经验财富

## 相关

- [[STM32F103C8T6 工程总览]] · [[外设 Demo 合集]]（Key/OLED 驱动同源）