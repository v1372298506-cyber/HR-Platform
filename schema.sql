-- ═══════════════════════════════════════════════
-- 【帧颜·兰台序】人事管理平台 — 数据库初始化脚本
-- 执行前请先创建数据库并选中：
--   CREATE DATABASE hr_system CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
--   USE hr_system;
-- ═══════════════════════════════════════════════

CREATE DATABASE IF NOT EXISTS `hr_system`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `hr_system`;

-- ── 应用数据键值表（对应原 localStorage，key=模块名，value=JSON数组）
CREATE TABLE IF NOT EXISTS `app_data` (
  `key`        VARCHAR(100)  NOT NULL,
  `value`      LONGTEXT,
  `updated_at` TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── 简历文件表（元数据，文件本体存 OSS）
CREATE TABLE IF NOT EXISTS `resume_files` (
  `id`          VARCHAR(64)   NOT NULL,
  `cand_id`     VARCHAR(64)   NOT NULL,
  `filename`    VARCHAR(500)  NOT NULL,
  `oss_key`     VARCHAR(1000) NOT NULL,
  `size`        INT           NOT NULL DEFAULT 0,
  `upload_date` VARCHAR(30)   DEFAULT NULL,
  `created_at`  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_cand_id` (`cand_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
