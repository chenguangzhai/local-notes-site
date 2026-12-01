---
type: 参考
tags:
  - 参考工程
  - STM32
  - LittleFS
  - Flash
created: 2026-11-19
source: D:\All_projects\STM32_Project\HAL\STM32F407VET6\Flash
---

# F407 Flash W25Q128 LittleFS 工程

## 干了什么

`HAL/STM32F407VET6/Flash/`：在 F407 上把 **W25Q128 外部 SPI Flash 格式化为 LittleFS 文件系统，并注册成 LVGL 的文件驱动**，让 LVGL 图片/字库可以直接从外部 Flash 加载。是 [[STM32F407VET6 工程总览]] 主线里的存储练习站。

## 用到的东西

- **W25Q128 驱动**（`Hardware/Flash/W25Q128.c`，SPI1 + CS 宏）：头文件里把 W25Q 全系命令表注释了个遍（写使能 0x06、页编程 0x02、4KB 扇区擦 0x20、JEDEC ID 0x9F、四线读等）——当命令字典查很方便
- **LittleFS 移植层**（`Hardware/Flash/Littlefs/lfs_port.c`）：
  - 块大小 4096、块数按 16MB 算；`block_prog` 内部按 256B 页对齐拆分写入
  - `lfs_init()`：先 `lfs_mount`，失败就 `lfs_format` 再挂——空白片自动格式化
  - 自带软件 `lfs_crc`（LFS_NO_INTRINSICS 时用）
- **LVGL 对接**：`lv_littlefs_init()` 注册 `lv_fs_drv_t`，**盘符 `L:`**（`L:/xxx.bin`）；open/read/seek/tell/close 五件套齐全，注释强调 seek/tell 是 LVGL 加载图片/字库的必需项
- 显示侧沿用 GUI Guider + LVGL 那套（`TFTLCD/`），与 [[ZET6 LVGL 移植与 GUI Guider 工程]] 同构

## 值得留意的点

- 注释里记录了踩坑修复：LVGL 文件句柄分配用 `malloc/free` 而不是 `lv_mem_alloc/lv_mem_free`（「lv_malloc → malloc，全版本兼容」）
- 宏名沿用了 `W25Q64_*` 前缀（从 W25Q64 驱动改来），实际芯片是 W25Q128，读代码时别被迷惑
- 同名文件 `lfs_port.c` 在 `Environment_Display`/`WIFI` 工程里被改成了 **SD 卡 FatFs 驱动**（盘符 `0:`），两者不是一回事，见 [[F407 Environment_Display 宿主机工程]]
- main 里 LoRa/ESP8266/W25Q128_Test 均被注释，焦点只在「LVGL + LittleFS 跑通」

## 相关

- [[STM32F407VET6 工程总览]] · [[F407 Environment_Display 宿主机工程]]（姊妹工程，SD 卡版文件系统）· [[ZET6 LVGL 移植与 GUI Guider 工程]]
