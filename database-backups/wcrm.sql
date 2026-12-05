-- phpMyAdmin SQL Dump
-- version 5.2.3
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1:3306
-- Generation Time: Nov 09, 2026 at 11:05 AM
-- Server version: 8.4.7
-- PHP Version: 8.5.0

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `wcrm`
--

DELIMITER $$
--
-- Procedures
--
DROP PROCEDURE IF EXISTS `increment_automation_execution_count`$$
CREATE DEFINER=`root`@`localhost` PROCEDURE `increment_automation_execution_count` (IN `p_automation_id` CHAR(36))   BEGIN
    UPDATE automations
    SET
        execution_count = execution_count + 1,
        last_executed_at = CURRENT_TIMESTAMP(3)
    WHERE id = p_automation_id;
END$$

DROP PROCEDURE IF EXISTS `increment_flow_execution_count`$$
CREATE DEFINER=`root`@`localhost` PROCEDURE `increment_flow_execution_count` (IN `p_flow_id` CHAR(36))   BEGIN
    UPDATE flows
    SET
        execution_count = execution_count + 1,
        last_executed_at = CURRENT_TIMESTAMP(3)
    WHERE id = p_flow_id;
END$$

DROP PROCEDURE IF EXISTS `recompute_broadcast_counts`$$
CREATE DEFINER=`root`@`localhost` PROCEDURE `recompute_broadcast_counts` (IN `p_broadcast_id` CHAR(36))   BEGIN
    UPDATE broadcasts b
    LEFT JOIN (
        SELECT
            broadcast_id,

            SUM(
                CASE
                    WHEN status IN ('sent', 'delivered', 'read', 'replied')
                    THEN 1 ELSE 0
                END
            ) AS sent_count,

            SUM(
                CASE
                    WHEN status IN ('delivered', 'read', 'replied')
                    THEN 1 ELSE 0
                END
            ) AS delivered_count,

            SUM(
                CASE
                    WHEN status IN ('read', 'replied')
                    THEN 1 ELSE 0
                END
            ) AS read_count,

            SUM(
                CASE
                    WHEN status = 'replied'
                    THEN 1 ELSE 0
                END
            ) AS replied_count,

            SUM(
                CASE
                    WHEN status = 'failed'
                    THEN 1 ELSE 0
                END
            ) AS failed_count

        FROM broadcast_recipients
        WHERE broadcast_id = p_broadcast_id
        GROUP BY broadcast_id
    ) agg ON agg.broadcast_id = b.id

    SET
        b.sent_count = COALESCE(agg.sent_count, 0),
        b.delivered_count = COALESCE(agg.delivered_count, 0),
        b.read_count = COALESCE(agg.read_count, 0),
        b.replied_count = COALESCE(agg.replied_count, 0),
        b.failed_count = COALESCE(agg.failed_count, 0),
        b.updated_at = CURRENT_TIMESTAMP(3)

    WHERE b.id = p_broadcast_id;
END$$

DROP PROCEDURE IF EXISTS `_bcast_bump`$$
CREATE DEFINER=`root`@`localhost` PROCEDURE `_bcast_bump` (IN `p_broadcast_id` CHAR(36), IN `p_column` VARCHAR(50), IN `p_delta` INT)   BEGIN
    IF p_column = 'sent_count' THEN
        UPDATE broadcasts
        SET sent_count = GREATEST(0, sent_count + p_delta),
            updated_at = CURRENT_TIMESTAMP(3)
        WHERE id = p_broadcast_id;

    ELSEIF p_column = 'delivered_count' THEN
        UPDATE broadcasts
        SET delivered_count = GREATEST(0, delivered_count + p_delta),
            updated_at = CURRENT_TIMESTAMP(3)
        WHERE id = p_broadcast_id;

    ELSEIF p_column = 'read_count' THEN
        UPDATE broadcasts
        SET read_count = GREATEST(0, read_count + p_delta),
            updated_at = CURRENT_TIMESTAMP(3)
        WHERE id = p_broadcast_id;

    ELSEIF p_column = 'replied_count' THEN
        UPDATE broadcasts
        SET replied_count = GREATEST(0, replied_count + p_delta),
            updated_at = CURRENT_TIMESTAMP(3)
        WHERE id = p_broadcast_id;

    ELSEIF p_column = 'failed_count' THEN
        UPDATE broadcasts
        SET failed_count = GREATEST(0, failed_count + p_delta),
            updated_at = CURRENT_TIMESTAMP(3)
        WHERE id = p_broadcast_id;
    END IF;
END$$

DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `accounts`
--

DROP TABLE IF EXISTS `accounts`;
CREATE TABLE IF NOT EXISTS `accounts` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `owner_user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `default_currency` char(3) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'USD',
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_accounts_one_per_owner` (`owner_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `accounts`
--

INSERT INTO `accounts` (`id`, `name`, `owner_user_id`, `created_at`, `updated_at`, `default_currency`) VALUES
('7112a360-b14a-4af8-81ac-8c3fd05176af', 'jini', '48f790b2-79e8-4beb-93d3-c64e7546607d', '2026-11-01 11:42:20.299', '2026-11-01 11:42:20.299', 'USD'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'Shafi', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-10-28 11:01:01.995', '2026-10-28 11:01:01.995', 'USD');

-- --------------------------------------------------------

--
-- Table structure for table `account_invitations`
--

DROP TABLE IF EXISTS `account_invitations`;
CREATE TABLE IF NOT EXISTS `account_invitations` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `token_hash` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `role` enum('admin','agent','viewer') COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_by_user_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `label` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `expires_at` datetime(3) NOT NULL,
  `accepted_at` datetime(3) DEFAULT NULL,
  `accepted_by_user_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_account_invitations_token_hash` (`token_hash`),
  KEY `idx_account_invitations_account_pending` (`account_id`,`expires_at`,`accepted_at`),
  KEY `fk_account_invitations_created_by` (`created_by_user_id`),
  KEY `fk_account_invitations_accepted_by` (`accepted_by_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `account_invitations`
--

INSERT INTO `account_invitations` (`id`, `account_id`, `token_hash`, `role`, `created_by_user_id`, `label`, `created_at`, `expires_at`, `accepted_at`, `accepted_by_user_id`) VALUES
('0e8569b1-5b02-43e6-aa9e-d6329507ae13', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756', '6068ed45e4402160fd12c0b03ec8e2cce9a710ed71d3f70df46bd8f1b18189da', 'viewer', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', 'view', '2026-11-01 11:41:17.928', '2026-11-08 11:41:17.926', '2026-11-01 11:42:30.225', 'd5340fcd-0177-4988-ab70-26abef10a2d4'),
('0f5ecd71-de99-43f3-a6af-342054cdf817', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756', '92f95efee10f63f32a450ec095dd42eff02f3b5757e576bca4b08626b5368dec', 'agent', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', 'new', '2026-10-31 18:11:46.518', '2026-11-07 12:41:46.512', '2026-10-31 18:13:12.390', 'f7290809-6b5d-4dfc-a6bf-4b26a71b9382');

-- --------------------------------------------------------

--
-- Table structure for table `account_menu_visibility`
--

DROP TABLE IF EXISTS `account_menu_visibility`;
CREATE TABLE IF NOT EXISTS `account_menu_visibility` (
  `account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `role` enum('owner','admin','agent','viewer') COLLATE utf8mb4_unicode_ci NOT NULL,
  `menu_key` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `is_visible` tinyint(1) NOT NULL DEFAULT '1',
  `updated_by_user_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`account_id`,`role`,`menu_key`),
  KEY `idx_account_menu_visibility_role` (`account_id`,`role`),
  KEY `fk_account_menu_visibility_updated_by` (`updated_by_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `account_menu_visibility`
--

INSERT INTO `account_menu_visibility` (`account_id`, `role`, `menu_key`, `is_visible`, `updated_by_user_id`, `updated_at`) VALUES
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/agents', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/automations', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/automations/[id]/edit', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/automations/[id]/logs', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/automations/new', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/broadcasts', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/broadcasts/[id]', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/broadcasts/new', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/contacts', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/dashboard', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/flows', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/flows/[id]', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/flows/[id]/runs', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/inbox', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/notifications', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/pipelines', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings?tab=api', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings?tab=appearance', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings?tab=deals', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings?tab=fields', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings?tab=members', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings?tab=menu-visibility', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings?tab=overview', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings?tab=profile', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings?tab=quick-replies', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings?tab=security', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings?tab=templates', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'admin', '/settings?tab=whatsapp', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/agents', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/automations', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/automations/[id]/edit', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/automations/[id]/logs', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/automations/new', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/broadcasts', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/broadcasts/[id]', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/broadcasts/new', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/contacts', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/dashboard', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/flows', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/flows/[id]', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/flows/[id]/runs', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/inbox', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/notifications', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/pipelines', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings?tab=api', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings?tab=appearance', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings?tab=deals', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings?tab=fields', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings?tab=members', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings?tab=menu-visibility', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings?tab=overview', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings?tab=profile', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings?tab=quick-replies', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings?tab=security', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings?tab=templates', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent', '/settings?tab=whatsapp', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/agents', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/automations', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/automations/[id]/edit', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/automations/[id]/logs', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/automations/new', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/broadcasts', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/broadcasts/[id]', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/broadcasts/new', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/contacts', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/dashboard', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/flows', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/flows/[id]', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/flows/[id]/runs', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/inbox', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/notifications', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/pipelines', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings?tab=api', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings?tab=appearance', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings?tab=deals', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings?tab=fields', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings?tab=members', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings?tab=menu-visibility', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings?tab=overview', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings?tab=profile', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings?tab=quick-replies', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings?tab=security', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings?tab=templates', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963'),
('bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'viewer', '/settings?tab=whatsapp', 1, '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '2026-11-09 15:57:23.963');

-- --------------------------------------------------------

--
-- Table structure for table `ai_configs`
--

DROP TABLE IF EXISTS `ai_configs`;
CREATE TABLE IF NOT EXISTS `ai_configs` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_by` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `provider` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `model` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `api_key` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `system_prompt` text COLLATE utf8mb4_unicode_ci,
  `is_active` tinyint(1) NOT NULL DEFAULT '0',
  `auto_reply_enabled` tinyint(1) NOT NULL DEFAULT '0',
  `auto_reply_max_per_conversation` int NOT NULL DEFAULT '3',
  `embeddings_api_key` text COLLATE utf8mb4_unicode_ci,
  `handoff_agent_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ai_configs_account_id` (`account_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `ai_knowledge_chunks`
--

DROP TABLE IF EXISTS `ai_knowledge_chunks`;
CREATE TABLE IF NOT EXISTS `ai_knowledge_chunks` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `document_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `chunk_index` int NOT NULL DEFAULT '0',
  `content` longtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `embedding` longtext COLLATE utf8mb4_unicode_ci,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_ai_knowledge_chunks_account` (`account_id`),
  KEY `idx_ai_knowledge_chunks_document` (`document_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `ai_knowledge_documents`
--

DROP TABLE IF EXISTS `ai_knowledge_documents`;
CREATE TABLE IF NOT EXISTS `ai_knowledge_documents` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_by` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `title` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `content` longtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_ai_knowledge_documents_account` (`account_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `ai_usage_log`
--

DROP TABLE IF EXISTS `ai_usage_log`;
CREATE TABLE IF NOT EXISTS `ai_usage_log` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `conversation_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mode` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `provider` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `model` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `prompt_tokens` int NOT NULL DEFAULT '0',
  `completion_tokens` int NOT NULL DEFAULT '0',
  `total_tokens` int NOT NULL DEFAULT '0',
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_ai_usage_log_account_created` (`account_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `api_keys`
--

DROP TABLE IF EXISTS `api_keys`;
CREATE TABLE IF NOT EXISTS `api_keys` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_by` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `key_prefix` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `key_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `scopes` json NOT NULL,
  `last_used_at` datetime(3) DEFAULT NULL,
  `expires_at` datetime(3) DEFAULT NULL,
  `revoked_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_api_keys_key_hash` (`key_hash`),
  KEY `api_keys_account_id_idx` (`account_id`),
  KEY `api_keys_created_by_idx` (`created_by`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `auth_action_tokens`
--

DROP TABLE IF EXISTS `auth_action_tokens`;
CREATE TABLE IF NOT EXISTS `auth_action_tokens` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `token_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `expires_at` datetime(3) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_auth_action_tokens_hash` (`token_hash`),
  KEY `idx_auth_action_tokens_user` (`user_id`),
  KEY `idx_auth_action_tokens_expiry` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `auth_email_changes`
--

DROP TABLE IF EXISTS `auth_email_changes`;
CREATE TABLE IF NOT EXISTS `auth_email_changes` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `pending_email` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `old_token_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `new_token_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `old_confirmed_at` datetime(3) DEFAULT NULL,
  `new_confirmed_at` datetime(3) DEFAULT NULL,
  `expires_at` datetime(3) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_auth_email_changes_old_token` (`old_token_hash`),
  UNIQUE KEY `uq_auth_email_changes_new_token` (`new_token_hash`),
  KEY `idx_auth_email_changes_user` (`user_id`),
  KEY `idx_auth_email_changes_email` (`pending_email`),
  KEY `idx_auth_email_changes_expiry` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `auth_sessions`
--

DROP TABLE IF EXISTS `auth_sessions`;
CREATE TABLE IF NOT EXISTS `auth_sessions` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `token_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `expires_at` datetime(3) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `last_used_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_auth_sessions_token_hash` (`token_hash`),
  KEY `idx_auth_sessions_user_id` (`user_id`),
  KEY `idx_auth_sessions_expires_at` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `auth_sessions`
--

INSERT INTO `auth_sessions` (`id`, `user_id`, `token_hash`, `expires_at`, `created_at`, `last_used_at`) VALUES
('7015721b-5bde-43fc-9bb1-2a783482f04d', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', 'ffaf6e61b1538e8ec80aebf959b5a42d9179ac0b9c538ea736f15623afb222ac', '2026-11-16 15:57:08.829', '2026-11-09 15:57:08.831', '2026-11-09 16:35:57.875'),
('d4356181-4399-481f-825e-19b3f2b83881', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '220d80b3326e3a7a976ade0a1d5c5949f6ef5ee4bcd9b80eb089538d2faeefa5', '2026-11-12 12:37:57.742', '2026-11-05 12:37:57.743', '2026-11-05 15:03:25.754');

-- --------------------------------------------------------

--
-- Table structure for table `automations`
--

DROP TABLE IF EXISTS `automations`;
CREATE TABLE IF NOT EXISTS `automations` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` text COLLATE utf8mb4_unicode_ci,
  `trigger_type` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `trigger_config` json NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT '0',
  `execution_count` int NOT NULL DEFAULT '0',
  `last_executed_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_automations_user_id` (`user_id`),
  KEY `idx_automations_active_trigger` (`is_active`,`trigger_type`),
  KEY `idx_automations_account_id` (`account_id`),
  KEY `idx_automations_account_active_trigger` (`account_id`,`trigger_type`,`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `automation_logs`
--

DROP TABLE IF EXISTS `automation_logs`;
CREATE TABLE IF NOT EXISTS `automation_logs` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `automation_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `contact_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `trigger_event` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `steps_executed` json NOT NULL,
  `status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `error_message` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_automation_logs_automation` (`automation_id`,`created_at`),
  KEY `idx_automation_logs_user` (`user_id`),
  KEY `fk_automation_logs_contact` (`contact_id`),
  KEY `idx_automation_logs_account_id` (`account_id`)
) ;

-- --------------------------------------------------------

--
-- Table structure for table `automation_pending_executions`
--

DROP TABLE IF EXISTS `automation_pending_executions`;
CREATE TABLE IF NOT EXISTS `automation_pending_executions` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `automation_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `contact_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `log_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `parent_step_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `branch` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `next_step_position` int NOT NULL,
  `context` json NOT NULL,
  `status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `run_at` datetime(3) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_automation_pending_due` (`status`,`run_at`),
  KEY `fk_automation_pending_automation` (`automation_id`),
  KEY `fk_automation_pending_user` (`user_id`),
  KEY `fk_automation_pending_contact` (`contact_id`),
  KEY `fk_automation_pending_log` (`log_id`),
  KEY `fk_automation_pending_parent_step` (`parent_step_id`),
  KEY `idx_automation_pending_executions_account_id` (`account_id`)
) ;

-- --------------------------------------------------------

--
-- Table structure for table `automation_steps`
--

DROP TABLE IF EXISTS `automation_steps`;
CREATE TABLE IF NOT EXISTS `automation_steps` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `automation_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `parent_step_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `branch` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `step_type` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `step_config` json NOT NULL,
  `position` int NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_automation_steps_automation_id` (`automation_id`,`position`),
  KEY `idx_automation_steps_parent` (`parent_step_id`)
) ;

-- --------------------------------------------------------

--
-- Table structure for table `broadcasts`
--

DROP TABLE IF EXISTS `broadcasts`;
CREATE TABLE IF NOT EXISTS `broadcasts` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `template_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `template_language` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'en_US',
  `template_variables` json DEFAULT NULL,
  `audience_filter` json DEFAULT NULL,
  `scheduled_at` datetime(3) DEFAULT NULL,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'draft',
  `total_recipients` int NOT NULL DEFAULT '0',
  `sent_count` int NOT NULL DEFAULT '0',
  `delivered_count` int NOT NULL DEFAULT '0',
  `read_count` int NOT NULL DEFAULT '0',
  `replied_count` int NOT NULL DEFAULT '0',
  `failed_count` int NOT NULL DEFAULT '0',
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `delivery_locked_at` datetime(3) DEFAULT NULL,
  `delivery_lock_token` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `fk_broadcasts_user` (`user_id`),
  KEY `idx_broadcasts_account_id` (`account_id`),
  KEY `idx_broadcasts_account_delivery_lock` (`account_id`,`delivery_locked_at`)
) ;

--
-- Triggers `broadcasts`
--
DROP TRIGGER IF EXISTS `set_updated_at_broadcasts`;
DELIMITER $$
CREATE TRIGGER `set_updated_at_broadcasts` BEFORE UPDATE ON `broadcasts` FOR EACH ROW BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END
$$
DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `broadcast_recipients`
--

DROP TABLE IF EXISTS `broadcast_recipients`;
CREATE TABLE IF NOT EXISTS `broadcast_recipients` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `broadcast_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `contact_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `sent_at` datetime(3) DEFAULT NULL,
  `delivered_at` datetime(3) DEFAULT NULL,
  `read_at` datetime(3) DEFAULT NULL,
  `replied_at` datetime(3) DEFAULT NULL,
  `error_message` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `whatsapp_message_id` text COLLATE utf8mb4_unicode_ci,
  `whatsapp_message_id_unique` varchar(255) COLLATE utf8mb4_unicode_ci GENERATED ALWAYS AS ((case when (`whatsapp_message_id` is null) then NULL else left(`whatsapp_message_id`,255) end)) STORED,
  `template_params` json DEFAULT NULL,
  `delivery_attempt_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `delivery_started_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_broadcast_recipients_wamid` (`whatsapp_message_id_unique`),
  KEY `idx_broadcast_recipients_broadcast` (`broadcast_id`),
  KEY `idx_broadcast_recipients_broadcast_status` (`broadcast_id`,`status`),
  KEY `fk_broadcast_recipients_contact` (`contact_id`)
) ;

--
-- Triggers `broadcast_recipients`
--
DROP TRIGGER IF EXISTS `trg_broadcast_recipients_after_delete`;
DELIMITER $$
CREATE TRIGGER `trg_broadcast_recipients_after_delete` AFTER DELETE ON `broadcast_recipients` FOR EACH ROW BEGIN

    IF OLD.status = 'sent' THEN
        CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);

    ELSEIF OLD.status = 'delivered' THEN
        CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);
        CALL _bcast_bump(OLD.broadcast_id, 'delivered_count', -1);

    ELSEIF OLD.status = 'read' THEN
        CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);
        CALL _bcast_bump(OLD.broadcast_id, 'delivered_count', -1);
        CALL _bcast_bump(OLD.broadcast_id, 'read_count', -1);

    ELSEIF OLD.status = 'replied' THEN
        CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);
        CALL _bcast_bump(OLD.broadcast_id, 'delivered_count', -1);
        CALL _bcast_bump(OLD.broadcast_id, 'read_count', -1);
        CALL _bcast_bump(OLD.broadcast_id, 'replied_count', -1);

    ELSEIF OLD.status = 'failed' THEN
        CALL _bcast_bump(OLD.broadcast_id, 'failed_count', -1);
    END IF;

END
$$
DELIMITER ;
DROP TRIGGER IF EXISTS `trg_broadcast_recipients_after_insert`;
DELIMITER $$
CREATE TRIGGER `trg_broadcast_recipients_after_insert` AFTER INSERT ON `broadcast_recipients` FOR EACH ROW BEGIN

    IF NEW.status = 'sent' THEN
        CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);

    ELSEIF NEW.status = 'delivered' THEN
        CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);
        CALL _bcast_bump(NEW.broadcast_id, 'delivered_count', 1);

    ELSEIF NEW.status = 'read' THEN
        CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);
        CALL _bcast_bump(NEW.broadcast_id, 'delivered_count', 1);
        CALL _bcast_bump(NEW.broadcast_id, 'read_count', 1);

    ELSEIF NEW.status = 'replied' THEN
        CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);
        CALL _bcast_bump(NEW.broadcast_id, 'delivered_count', 1);
        CALL _bcast_bump(NEW.broadcast_id, 'read_count', 1);
        CALL _bcast_bump(NEW.broadcast_id, 'replied_count', 1);

    ELSEIF NEW.status = 'failed' THEN
        CALL _bcast_bump(NEW.broadcast_id, 'failed_count', 1);
    END IF;

END
$$
DELIMITER ;
DROP TRIGGER IF EXISTS `trg_broadcast_recipients_after_update`;
DELIMITER $$
CREATE TRIGGER `trg_broadcast_recipients_after_update` AFTER UPDATE ON `broadcast_recipients` FOR EACH ROW BEGIN

    IF OLD.status <> NEW.status THEN

        -- Remove OLD status contribution
        IF OLD.status = 'sent' THEN
            CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);

        ELSEIF OLD.status = 'delivered' THEN
            CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);
            CALL _bcast_bump(OLD.broadcast_id, 'delivered_count', -1);

        ELSEIF OLD.status = 'read' THEN
            CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);
            CALL _bcast_bump(OLD.broadcast_id, 'delivered_count', -1);
            CALL _bcast_bump(OLD.broadcast_id, 'read_count', -1);

        ELSEIF OLD.status = 'replied' THEN
            CALL _bcast_bump(OLD.broadcast_id, 'sent_count', -1);
            CALL _bcast_bump(OLD.broadcast_id, 'delivered_count', -1);
            CALL _bcast_bump(OLD.broadcast_id, 'read_count', -1);
            CALL _bcast_bump(OLD.broadcast_id, 'replied_count', -1);

        ELSEIF OLD.status = 'failed' THEN
            CALL _bcast_bump(OLD.broadcast_id, 'failed_count', -1);
        END IF;


        -- Add NEW status contribution
        IF NEW.status = 'sent' THEN
            CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);

        ELSEIF NEW.status = 'delivered' THEN
            CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);
            CALL _bcast_bump(NEW.broadcast_id, 'delivered_count', 1);

        ELSEIF NEW.status = 'read' THEN
            CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);
            CALL _bcast_bump(NEW.broadcast_id, 'delivered_count', 1);
            CALL _bcast_bump(NEW.broadcast_id, 'read_count', 1);

        ELSEIF NEW.status = 'replied' THEN
            CALL _bcast_bump(NEW.broadcast_id, 'sent_count', 1);
            CALL _bcast_bump(NEW.broadcast_id, 'delivered_count', 1);
            CALL _bcast_bump(NEW.broadcast_id, 'read_count', 1);
            CALL _bcast_bump(NEW.broadcast_id, 'replied_count', 1);

        ELSEIF NEW.status = 'failed' THEN
            CALL _bcast_bump(NEW.broadcast_id, 'failed_count', 1);
        END IF;

    END IF;

END
$$
DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `contacts`
--

DROP TABLE IF EXISTS `contacts`;
CREATE TABLE IF NOT EXISTS `contacts` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `phone` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `company` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `avatar_url` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `wa_user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `wa_parent_user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `wa_username` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `phone_normalized` varchar(64) COLLATE utf8mb4_unicode_ci GENERATED ALWAYS AS (nullif(regexp_replace(`phone`,_utf8mb4'[^0-9]',_cp850''),_utf8mb4'')) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_contacts_account_wa_user_id` (`account_id`,`wa_user_id`),
  UNIQUE KEY `idx_contacts_account_phone_normalized` (`account_id`,`phone_normalized`),
  KEY `idx_contacts_user_id` (`user_id`),
  KEY `idx_contacts_phone` (`phone`),
  KEY `idx_contacts_account_id` (`account_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `contacts`
--

INSERT INTO `contacts` (`id`, `user_id`, `phone`, `name`, `email`, `company`, `avatar_url`, `created_at`, `updated_at`, `account_id`, `wa_user_id`, `wa_parent_user_id`, `wa_username`) VALUES
('32ab948b-87cb-4e8c-8d9a-3b4aea5906da', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '7845120369', 'aa', 'aa@gmail.com', 'aaaaaaa', NULL, '2026-10-29 13:05:19.126', '2026-10-29 13:05:19.126', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756', NULL, NULL, NULL),
('8eac434d-47f0-4bac-bb0d-800b3935fcc3', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '5548236987', 'aall', 'aall@gmail.com', 'ss', NULL, '2026-11-05 11:04:01.427', '2026-11-05 11:04:01.427', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756', NULL, NULL, NULL);

--
-- Triggers `contacts`
--
DROP TRIGGER IF EXISTS `set_updated_at_contacts`;
DELIMITER $$
CREATE TRIGGER `set_updated_at_contacts` BEFORE UPDATE ON `contacts` FOR EACH ROW BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END
$$
DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `contact_custom_values`
--

DROP TABLE IF EXISTS `contact_custom_values`;
CREATE TABLE IF NOT EXISTS `contact_custom_values` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `contact_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `custom_field_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `value` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_contact_custom_field` (`contact_id`,`custom_field_id`),
  KEY `fk_custom_values_field` (`custom_field_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `contact_notes`
--

DROP TABLE IF EXISTS `contact_notes`;
CREATE TABLE IF NOT EXISTS `contact_notes` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `contact_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `note_text` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `fk_contact_notes_contact` (`contact_id`),
  KEY `fk_contact_notes_user` (`user_id`),
  KEY `idx_contact_notes_account_id` (`account_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `contact_tags`
--

DROP TABLE IF EXISTS `contact_tags`;
CREATE TABLE IF NOT EXISTS `contact_tags` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `contact_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tag_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_contact_tag` (`contact_id`,`tag_id`),
  KEY `idx_contact_tags_contact` (`contact_id`),
  KEY `idx_contact_tags_tag` (`tag_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `conversations`
--

DROP TABLE IF EXISTS `conversations`;
CREATE TABLE IF NOT EXISTS `conversations` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `contact_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'open',
  `assigned_agent_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_message_text` text COLLATE utf8mb4_unicode_ci,
  `last_message_at` datetime(3) DEFAULT NULL,
  `unread_count` int NOT NULL DEFAULT '0',
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `ai_autoreply_disabled` tinyint(1) NOT NULL DEFAULT '0',
  `ai_reply_count` int NOT NULL DEFAULT '0',
  `ai_handoff_summary` text COLLATE utf8mb4_unicode_ci,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_conversations_account_contact` (`account_id`,`contact_id`),
  KEY `idx_conversations_user_id` (`user_id`),
  KEY `idx_conversations_contact_id` (`contact_id`),
  KEY `idx_conversations_account_id` (`account_id`)
) ;

--
-- Triggers `conversations`
--
DROP TRIGGER IF EXISTS `set_updated_at_conversations`;
DELIMITER $$
CREATE TRIGGER `set_updated_at_conversations` BEFORE UPDATE ON `conversations` FOR EACH ROW BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END
$$
DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `custom_fields`
--

DROP TABLE IF EXISTS `custom_fields`;
CREATE TABLE IF NOT EXISTS `custom_fields` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `field_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `field_type` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'text',
  `field_options` json DEFAULT NULL,
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `fk_custom_fields_user` (`user_id`),
  KEY `idx_custom_fields_account_id` (`account_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `deals`
--

DROP TABLE IF EXISTS `deals`;
CREATE TABLE IF NOT EXISTS `deals` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `pipeline_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `stage_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `contact_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `conversation_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assigned_to` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `value` decimal(12,2) NOT NULL DEFAULT '0.00',
  `currency` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT 'USD',
  `notes` text COLLATE utf8mb4_unicode_ci,
  `expected_close_date` date DEFAULT NULL,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'open',
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_deals_pipeline` (`pipeline_id`),
  KEY `idx_deals_stage` (`stage_id`),
  KEY `fk_deals_user` (`user_id`),
  KEY `fk_deals_conversation` (`conversation_id`),
  KEY `idx_deals_assigned_to` (`assigned_to`),
  KEY `fk_deals_contact` (`contact_id`),
  KEY `idx_deals_account_id` (`account_id`)
) ;

--
-- Dumping data for table `deals`
--

INSERT INTO `deals` (`id`, `user_id`, `pipeline_id`, `stage_id`, `contact_id`, `conversation_id`, `assigned_to`, `title`, `value`, `currency`, `notes`, `expected_close_date`, `status`, `created_at`, `updated_at`, `account_id`) VALUES
('17de85a6-52cc-4ba5-ac5d-6ce9a36c0bb8', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '4fcabfbb-9b00-48b9-bcf8-e07591944ae9', '3557c2f3-c2f0-4ca9-a697-50f92dc80946', '32ab948b-87cb-4e8c-8d9a-3b4aea5906da', NULL, 'b2a8f28f-1dec-4bb9-ac3b-80a65c51fae8', 'kk', 0.00, 'USD', NULL, NULL, 'open', '2026-11-04 12:07:14.663', '2026-11-04 12:07:14.663', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756'),
('40bc7cbc-5a4f-4830-a72d-934aabe16866', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '4fcabfbb-9b00-48b9-bcf8-e07591944ae9', '5bcac880-3d4d-48cf-baf0-ef6215338095', '32ab948b-87cb-4e8c-8d9a-3b4aea5906da', NULL, 'b2a8f28f-1dec-4bb9-ac3b-80a65c51fae8', 'hh', 555.00, 'USD', NULL, '2026-11-05', 'open', '2026-11-04 11:38:52.754', '2026-11-04 11:38:52.754', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756'),
('5ea0f4a2-75ab-45a8-9afb-e851312a392c', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', 'a7ef2e66-196f-4cbd-811d-2d34f752b3f2', 'b0a0e533-f762-43ff-b559-2153ff9b43e2', '8eac434d-47f0-4bac-bb0d-800b3935fcc3', NULL, NULL, 'aall', 0.00, 'USD', NULL, NULL, 'open', '2026-11-05 11:04:02.650', '2026-11-05 11:04:02.650', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756'),
('817c4923-3912-44cf-b8dd-a937206ec7fa', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '4fcabfbb-9b00-48b9-bcf8-e07591944ae9', '7e8a0a1a-62e5-49ea-aad7-bb1518a0487c', '32ab948b-87cb-4e8c-8d9a-3b4aea5906da', NULL, 'b2a8f28f-1dec-4bb9-ac3b-80a65c51fae8', 'aaaaaa', 9999999999.99, 'USD', NULL, NULL, 'open', '2026-11-04 12:07:41.397', '2026-11-04 12:07:41.397', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756'),
('8837d053-18b0-4358-8db5-1bc7149b6262', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '4fcabfbb-9b00-48b9-bcf8-e07591944ae9', '5bcac880-3d4d-48cf-baf0-ef6215338095', '32ab948b-87cb-4e8c-8d9a-3b4aea5906da', NULL, NULL, 'aa', 0.00, 'USD', NULL, NULL, 'open', '2026-10-29 13:06:43.248', '2026-10-29 13:06:43.248', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756'),
('ae853b61-7aec-4d7b-9438-1f0e515d5934', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '4fcabfbb-9b00-48b9-bcf8-e07591944ae9', '5bcac880-3d4d-48cf-baf0-ef6215338095', '32ab948b-87cb-4e8c-8d9a-3b4aea5906da', NULL, NULL, 'new deal', 9999999999.99, 'USD', NULL, '2026-10-29', 'open', '2026-10-29 13:06:20.281', '2026-10-29 13:06:20.281', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756'),
('c334c1c4-7e45-41d9-98ba-ee3128d4b009', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', '4fcabfbb-9b00-48b9-bcf8-e07591944ae9', '5bcac880-3d4d-48cf-baf0-ef6215338095', '32ab948b-87cb-4e8c-8d9a-3b4aea5906da', NULL, 'b2a8f28f-1dec-4bb9-ac3b-80a65c51fae8', 'aa', 0.00, 'USD', NULL, '2026-11-03', 'open', '2026-11-03 17:45:29.926', '2026-11-03 17:45:29.926', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756');

--
-- Triggers `deals`
--
DROP TRIGGER IF EXISTS `set_updated_at_deals`;
DELIMITER $$
CREATE TRIGGER `set_updated_at_deals` BEFORE UPDATE ON `deals` FOR EACH ROW BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END
$$
DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `flows`
--

DROP TABLE IF EXISTS `flows`;
CREATE TABLE IF NOT EXISTS `flows` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` text COLLATE utf8mb4_unicode_ci,
  `status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'draft',
  `trigger_type` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `trigger_config` json NOT NULL,
  `entry_node_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `fallback_policy` json NOT NULL,
  `execution_count` int NOT NULL DEFAULT '0',
  `last_executed_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_flows_active_trigger` (`user_id`,`trigger_type`,`status`),
  KEY `idx_flows_account_id` (`account_id`),
  KEY `idx_flows_account_active` (`account_id`,`status`)
) ;

--
-- Dumping data for table `flows`
--

INSERT INTO `flows` (`id`, `user_id`, `name`, `description`, `status`, `trigger_type`, `trigger_config`, `entry_node_id`, `fallback_policy`, `execution_count`, `last_executed_at`, `created_at`, `updated_at`, `account_id`) VALUES
('82db5823-f445-4c7f-b2fd-7fb3b569a53f', 'f7290809-6b5d-4dfc-a6bf-4b26a71b9382', 'hi', NULL, 'draft', 'keyword', '{\"keywords\": []}', NULL, '{\"on_exhaust\": \"handoff\", \"max_reprompts\": 2, \"on_timeout_hours\": 24, \"on_unknown_reply\": \"reprompt\"}', 0, NULL, '2026-10-31 18:17:38.918', '2026-10-31 18:17:38.918', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756');

--
-- Triggers `flows`
--
DROP TRIGGER IF EXISTS `trg_flows_updated_at`;
DELIMITER $$
CREATE TRIGGER `trg_flows_updated_at` BEFORE UPDATE ON `flows` FOR EACH ROW SET NEW.updated_at = CURRENT_TIMESTAMP(3)
$$
DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `flow_nodes`
--

DROP TABLE IF EXISTS `flow_nodes`;
CREATE TABLE IF NOT EXISTS `flow_nodes` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `flow_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `node_key` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `node_type` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `config` json NOT NULL,
  `position_x` int NOT NULL DEFAULT '0',
  `position_y` int NOT NULL DEFAULT '0',
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_flow_nodes_flow_key` (`flow_id`,`node_key`),
  KEY `idx_flow_nodes_flow` (`flow_id`)
) ;

-- --------------------------------------------------------

--
-- Table structure for table `flow_runs`
--

DROP TABLE IF EXISTS `flow_runs`;
CREATE TABLE IF NOT EXISTS `flow_runs` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `flow_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `contact_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `conversation_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active',
  `current_node_key` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_prompt_message_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `vars` json NOT NULL,
  `reprompt_count` int NOT NULL DEFAULT '0',
  `started_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `last_advanced_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `ended_at` datetime(3) DEFAULT NULL,
  `end_reason` text COLLATE utf8mb4_unicode_ci,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `active_contact_guard` char(36) COLLATE utf8mb4_unicode_ci GENERATED ALWAYS AS ((case when (`status` = _utf8mb4'active') then `contact_id` else NULL end)) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_flow_runs_active_contact` (`user_id`,`active_contact_guard`),
  KEY `idx_flow_runs_active_advanced` (`status`,`last_advanced_at`),
  KEY `idx_flow_runs_flow_started` (`flow_id`,`started_at`),
  KEY `fk_flow_runs_conversation` (`conversation_id`),
  KEY `fk_flow_runs_prompt_message` (`last_prompt_message_id`),
  KEY `idx_flow_runs_account_id` (`account_id`),
  KEY `fk_flow_runs_contact` (`contact_id`)
) ;

-- --------------------------------------------------------

--
-- Table structure for table `flow_run_events`
--

DROP TABLE IF EXISTS `flow_run_events`;
CREATE TABLE IF NOT EXISTS `flow_run_events` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `flow_run_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `event_type` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `node_key` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `payload` json NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_flow_run_events_run_type` (`flow_run_id`,`event_type`),
  KEY `idx_flow_run_events_run_time` (`flow_run_id`,`created_at`)
) ;

-- --------------------------------------------------------

--
-- Table structure for table `member_presence`
--

DROP TABLE IF EXISTS `member_presence`;
CREATE TABLE IF NOT EXISTS `member_presence` (
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'online',
  `last_seen_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`user_id`),
  KEY `idx_member_presence_account` (`account_id`),
  KEY `idx_member_presence_last_seen` (`last_seen_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `member_presence`
--

INSERT INTO `member_presence` (`user_id`, `account_id`, `status`, `last_seen_at`) VALUES
('48f790b2-79e8-4beb-93d3-c64e7546607d', '7112a360-b14a-4af8-81ac-8c3fd05176af', 'online', '2026-11-01 11:43:26.010'),
('59369efa-1f58-4805-a6b0-5c3ad2e85ab6', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'away', '2026-11-09 16:35:45.145'),
('d5340fcd-0177-4988-ab70-26abef10a2d4', '8891b733-9dfa-4951-a015-48ea33b5fff7', 'online', '2026-11-09 15:56:45.829'),
('f7290809-6b5d-4dfc-a6bf-4b26a71b9382', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'away', '2026-10-31 18:18:50.743');

-- --------------------------------------------------------

--
-- Table structure for table `messages`
--

DROP TABLE IF EXISTS `messages`;
CREATE TABLE IF NOT EXISTS `messages` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `conversation_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sender_type` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sender_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `content_type` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'text',
  `content_text` text COLLATE utf8mb4_unicode_ci,
  `media_url` text COLLATE utf8mb4_unicode_ci,
  `template_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `message_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'sent',
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `reply_to_message_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `interactive_reply_id` text COLLATE utf8mb4_unicode_ci,
  `media_type` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `error_code` int DEFAULT NULL,
  `error_title` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `error_details` text COLLATE utf8mb4_unicode_ci,
  `ai_generated` tinyint(1) NOT NULL DEFAULT '0',
  `interactive_payload` json DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_messages_conversation_message_id` (`conversation_id`,`message_id`),
  KEY `idx_messages_conversation` (`conversation_id`),
  KEY `idx_messages_message_id` (`message_id`),
  KEY `fk_messages_reply_to` (`reply_to_message_id`)
) ;

-- --------------------------------------------------------

--
-- Table structure for table `message_reactions`
--

DROP TABLE IF EXISTS `message_reactions`;
CREATE TABLE IF NOT EXISTS `message_reactions` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `message_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `conversation_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `actor_type` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `actor_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `emoji` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_message_reaction_actor` (`message_id`,`actor_type`,`actor_id`),
  KEY `idx_message_reactions_conversation` (`conversation_id`),
  KEY `idx_message_reactions_message` (`message_id`)
) ;

-- --------------------------------------------------------

--
-- Table structure for table `message_templates`
--

DROP TABLE IF EXISTS `message_templates`;
CREATE TABLE IF NOT EXISTS `message_templates` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `category` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Marketing',
  `language` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'en_US',
  `header_type` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `header_content` text COLLATE utf8mb4_unicode_ci,
  `body_text` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `footer_text` text COLLATE utf8mb4_unicode_ci,
  `buttons` json DEFAULT NULL,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `sample_values` json DEFAULT NULL,
  `meta_template_id` text COLLATE utf8mb4_unicode_ci,
  `rejection_reason` text COLLATE utf8mb4_unicode_ci,
  `quality_score` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `header_handle` text COLLATE utf8mb4_unicode_ci,
  `header_media_url` text COLLATE utf8mb4_unicode_ci,
  `submission_error` text COLLATE utf8mb4_unicode_ci,
  `last_submitted_at` datetime(3) DEFAULT NULL,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `message_templates_user_name_language_key` (`user_id`,`name`,`language`),
  KEY `idx_message_templates_meta_template_id` (`meta_template_id`(191)),
  KEY `idx_message_templates_account_id` (`account_id`)
) ;

--
-- Triggers `message_templates`
--
DROP TRIGGER IF EXISTS `set_updated_at_message_templates`;
DELIMITER $$
CREATE TRIGGER `set_updated_at_message_templates` BEFORE UPDATE ON `message_templates` FOR EACH ROW BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END
$$
DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `migration_ledger`
--

DROP TABLE IF EXISTS `migration_ledger`;
CREATE TABLE IF NOT EXISTS `migration_ledger` (
  `migration_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `checksum` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `applied_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `verified_at` datetime(3) DEFAULT NULL,
  `verification_notes` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`migration_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `migration_ledger`
--

INSERT INTO `migration_ledger` (`migration_name`, `checksum`, `applied_at`, `verified_at`, `verification_notes`) VALUES
('045_broadcast_delivery_claims.sql', '06c0cabe7fa24417b1033da96bf0d98423d36a3ef91e0075653d325892c1ad27', '2026-10-28 13:09:47.974', '2026-10-28 13:09:47.974', 'Recorded only after explicit post-repair schema verification'),
('046_broadcast_delivery_claim_repair.sql', '58df05820f11df23239e3ca2cc18ad1fa0c73bc20ee8212ec6927f27f30ef778', '2026-10-28 13:09:47.643', '2026-10-28 13:09:47.643', 'Explicit local verification after idempotent repair'),
('047_flow_runs_active_contact_guard_repair.sql', '5d2e02d4ec773240c07661590451db3a505604c3f581fbf8c126bb494a71296a', '2026-10-30 11:17:00.427', '2026-10-30 11:17:00.427', 'Applied-and-verified-on-local-wcrm-MySQL-8.4.7'),
('048_message_reply_schema_repair.sql', 'ca8bc5d75965e5daeaac5fa24c77b6e7da9108ee976223ee37199d3d09becf6c', '2026-10-30 11:42:30.169', '2026-10-30 11:42:30.169', 'Verified nullable column, supporting index, and SET NULL self-reference');

-- --------------------------------------------------------

--
-- Table structure for table `notifications`
--

DROP TABLE IF EXISTS `notifications`;
CREATE TABLE IF NOT EXISTS `notifications` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'conversation_assigned',
  `conversation_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `contact_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actor_user_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `body` text COLLATE utf8mb4_unicode_ci,
  `read_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_notifications_user_created` (`user_id`,`created_at`),
  KEY `idx_notifications_user_unread` (`user_id`,`read_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `pipelines`
--

DROP TABLE IF EXISTS `pipelines`;
CREATE TABLE IF NOT EXISTS `pipelines` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `fk_pipelines_user` (`user_id`),
  KEY `idx_pipelines_account_id` (`account_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `pipelines`
--

INSERT INTO `pipelines` (`id`, `user_id`, `name`, `created_at`, `account_id`) VALUES
('4fcabfbb-9b00-48b9-bcf8-e07591944ae9', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', 'aaaaa', '2026-10-29 13:05:35.111', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756'),
('a7ef2e66-196f-4cbd-811d-2d34f752b3f2', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', 'Sales Pipeline', '2026-10-29 13:05:22.587', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756');

-- --------------------------------------------------------

--
-- Table structure for table `pipeline_stages`
--

DROP TABLE IF EXISTS `pipeline_stages`;
CREATE TABLE IF NOT EXISTS `pipeline_stages` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `pipeline_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `position` int NOT NULL DEFAULT '0',
  `color` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '#3b82f6',
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_pipeline_stages_pipeline` (`pipeline_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `pipeline_stages`
--

INSERT INTO `pipeline_stages` (`id`, `pipeline_id`, `name`, `position`, `color`, `created_at`) VALUES
('13d8bdca-405d-44c1-8342-78578bc7041c', 'a7ef2e66-196f-4cbd-811d-2d34f752b3f2', 'Proposal Sent', 2, '#f97316', '2026-10-29 13:05:22.641'),
('1e26ae6b-9526-470f-a68c-d18cb1fcfecc', '4fcabfbb-9b00-48b9-bcf8-e07591944ae9', 'Negotiation', 3, '#8b5cf6', '2026-10-29 13:05:35.147'),
('3557c2f3-c2f0-4ca9-a697-50f92dc80946', '4fcabfbb-9b00-48b9-bcf8-e07591944ae9', 'Qualified', 1, '#eab308', '2026-10-29 13:05:35.147'),
('56b36a42-738a-4ea8-b49f-1ce61b7d1342', 'a7ef2e66-196f-4cbd-811d-2d34f752b3f2', 'Won', 4, '#22c55e', '2026-10-29 13:05:22.641'),
('5bcac880-3d4d-48cf-baf0-ef6215338095', '4fcabfbb-9b00-48b9-bcf8-e07591944ae9', 'New Lead', 0, '#3b82f6', '2026-10-29 13:05:35.147'),
('7bf62bc8-7208-40e2-8082-b92fe1bad917', 'a7ef2e66-196f-4cbd-811d-2d34f752b3f2', 'Negotiation', 3, '#8b5cf6', '2026-10-29 13:05:22.641'),
('7e8a0a1a-62e5-49ea-aad7-bb1518a0487c', '4fcabfbb-9b00-48b9-bcf8-e07591944ae9', 'Won', 4, '#22c55e', '2026-10-29 13:05:35.147'),
('aeb6a2cf-0133-4243-8c6e-f9ce8141da3c', '4fcabfbb-9b00-48b9-bcf8-e07591944ae9', 'Proposal Sent', 2, '#f97316', '2026-10-29 13:05:35.147'),
('b0a0e533-f762-43ff-b559-2153ff9b43e2', 'a7ef2e66-196f-4cbd-811d-2d34f752b3f2', 'New Lead', 0, '#3b82f6', '2026-10-29 13:05:22.641'),
('e899e926-9787-4283-adfc-142debc45503', 'a7ef2e66-196f-4cbd-811d-2d34f752b3f2', 'Qualified', 1, '#eab308', '2026-10-29 13:05:22.641');

-- --------------------------------------------------------

--
-- Table structure for table `profiles`
--

DROP TABLE IF EXISTS `profiles`;
CREATE TABLE IF NOT EXISTS `profiles` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `full_name` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `email` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `avatar_url` text COLLATE utf8mb4_unicode_ci,
  `role` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT 'user',
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `beta_features` json NOT NULL DEFAULT (json_array()),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `account_role` enum('owner','admin','agent','viewer') COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_profiles_user_id` (`user_id`),
  KEY `idx_profiles_account_role` (`account_id`,`account_role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `profiles`
--

INSERT INTO `profiles` (`id`, `user_id`, `full_name`, `email`, `avatar_url`, `role`, `created_at`, `updated_at`, `beta_features`, `account_id`, `account_role`) VALUES
('0b47a2cf-e9db-4f53-abee-e3535f2809d7', '48f790b2-79e8-4beb-93d3-c64e7546607d', 'jini', 'jini@gmail.com', NULL, 'user', '2026-11-01 11:42:20.301', '2026-11-01 11:42:20.301', '[]', '7112a360-b14a-4af8-81ac-8c3fd05176af', 'owner'),
('6c5a430d-7f5a-449b-bf60-5abd5daca3de', 'd5340fcd-0177-4988-ab70-26abef10a2d4', 'aaliya', 'aaliyamdigitz@gmail.com', NULL, 'user', '2026-10-12 10:21:30.979', '2026-11-09 15:46:15.234', '[]', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent'),
('b2a8f28f-1dec-4bb9-ac3b-80a65c51fae8', '59369efa-1f58-4805-a6b0-5c3ad2e85ab6', 'Shafi', 'iamshafimc@gmail.com', NULL, 'user', '2026-10-28 11:01:01.998', '2026-11-05 11:42:27.139', '[]', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'owner'),
('bb1580e7-d917-40df-aef3-06ad03800e25', 'f7290809-6b5d-4dfc-a6bf-4b26a71b9382', 'sana', 'riyamdigitz@gmail.com', NULL, 'user', '2026-10-31 18:13:02.151', '2026-11-05 11:39:46.743', '[]', 'bc5ea5d9-2480-46a4-9344-7a9a5492f756', 'agent');

--
-- Triggers `profiles`
--
DROP TRIGGER IF EXISTS `set_updated_at_profiles`;
DELIMITER $$
CREATE TRIGGER `set_updated_at_profiles` BEFORE UPDATE ON `profiles` FOR EACH ROW BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END
$$
DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `projects`
--

DROP TABLE IF EXISTS `projects`;
CREATE TABLE IF NOT EXISTS `projects` (
  `id` bigint UNSIGNED NOT NULL AUTO_INCREMENT,
  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` text COLLATE utf8mb4_unicode_ci,
  `status` enum('pending','in_progress','finished') COLLATE utf8mb4_unicode_ci DEFAULT 'pending',
  `start_date` date DEFAULT NULL,
  `end_date` date DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `projects`
--

INSERT INTO `projects` (`id`, `title`, `description`, `status`, `start_date`, `end_date`, `created_at`, `updated_at`) VALUES
(2, 'hi', 'helloo', 'pending', '2026-11-25', '2026-12-03', '2026-11-02 11:21:04', '2026-11-02 11:21:13');

-- --------------------------------------------------------

--
-- Table structure for table `quick_replies`
--

DROP TABLE IF EXISTS `quick_replies`;
CREATE TABLE IF NOT EXISTS `quick_replies` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `kind` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'text',
  `content_text` text COLLATE utf8mb4_unicode_ci,
  `interactive_payload` json DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_quick_replies_account` (`account_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `schema_baselines`
--

DROP TABLE IF EXISTS `schema_baselines`;
CREATE TABLE IF NOT EXISTS `schema_baselines` (
  `baseline_name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `covered_from` char(3) COLLATE utf8mb4_unicode_ci NOT NULL,
  `covered_through` char(3) COLLATE utf8mb4_unicode_ci NOT NULL,
  `migration_set_checksum` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `postconditions_checksum` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `postconditions` json NOT NULL,
  `execution_history` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `verified_at_utc` datetime(3) NOT NULL,
  `verification_notes` varchar(1000) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`baseline_name`)
) ;

--
-- Dumping data for table `schema_baselines`
--

INSERT INTO `schema_baselines` (`baseline_name`, `covered_from`, `covered_through`, `migration_set_checksum`, `postconditions_checksum`, `postconditions`, `execution_history`, `verified_at_utc`, `verification_notes`) VALUES
('legacy-schema-001-044', '001', '044', '0608818aff6718ad4e5e31980326de6fc34c6c3a2ff82e14897942d045a0cc64', '8eb3cd3852171588d36c7f922b0f6f152bc354c842a5d4b8715988187a8c59a2', '[\"table:account_invitations\", \"table:accounts\", \"table:ai_configs\", \"table:ai_knowledge_chunks\", \"table:ai_knowledge_documents\", \"table:ai_usage_log\", \"table:api_keys\", \"table:auth_action_tokens\", \"table:auth_email_changes\", \"table:auth_sessions\", \"table:automation_logs\", \"table:automation_pending_executions\", \"table:automation_steps\", \"table:automations\", \"table:broadcast_recipients\", \"table:broadcasts\", \"table:contact_custom_values\", \"table:contact_notes\", \"table:contact_tags\", \"table:contacts\", \"table:conversations\", \"table:custom_fields\", \"table:deals\", \"table:flow_nodes\", \"table:flow_run_events\", \"table:flow_runs\", \"table:flows\", \"table:member_presence\", \"table:message_reactions\", \"table:message_templates\", \"table:messages\", \"table:notifications\", \"table:pipeline_stages\", \"table:pipelines\", \"table:profiles\", \"table:quick_replies\", \"table:storage_buckets\", \"table:tags\", \"table:users\", \"table:webhook_endpoints\", \"table:whatsapp_config\", \"column:deals.assigned_to\", \"column:broadcast_recipients.whatsapp_message_id\", \"column:broadcast_recipients.whatsapp_message_id_unique\", \"column:profiles.beta_features\", \"column:messages.reply_to_message_id\", \"column:messages.interactive_reply_id\", \"column:messages.media_type\", \"column:messages.error_code\", \"column:messages.error_title\", \"column:messages.error_details\", \"column:message_templates.sample_values\", \"column:message_templates.meta_template_id\", \"column:message_templates.rejection_reason\", \"column:message_templates.quality_score\", \"column:message_templates.header_handle\", \"column:message_templates.header_media_url\", \"column:message_templates.submission_error\", \"column:message_templates.last_submitted_at\", \"column:whatsapp_config.registered_at\", \"column:whatsapp_config.subscribed_apps_at\", \"column:whatsapp_config.mirror_inbound_media\", \"column:accounts.default_currency\", \"column:contacts.wa_user_id\", \"column:contacts.wa_parent_user_id\", \"column:contacts.wa_username\", \"column:contacts.phone_normalized\", \"column:broadcasts.delivery_locked_at\", \"index:deals.idx_deals_assigned_to\", \"index:broadcast_recipients.idx_broadcast_recipients_wamid\", \"index:broadcast_recipients.idx_broadcast_recipients_broadcast_status\", \"index:message_templates.message_templates_user_name_language_key\", \"index:whatsapp_config.uq_whatsapp_config_phone_number_id\", \"index:messages.idx_messages_conversation_message_id\", \"index:contacts.idx_contacts_account_wa_user_id\", \"index:contacts.idx_contacts_account_phone_normalized\", \"index:conversations.idx_conversations_account_contact\", \"index:automations.idx_automations_account_active_trigger\", \"index:flows.idx_flows_account_active\", \"index:messages.reply_to_message_id-leading\", \"check:deals.deals_status_check\", \"check:message_templates.chk_message_templates_status_meta\", \"check:flow_nodes.chk_flow_nodes_type\", \"routine:_bcast_bump\", \"routine:recompute_broadcast_counts\", \"routine:increment_automation_execution_count\", \"routine:increment_flow_execution_count\", \"trigger:trg_broadcast_recipients_after_insert\", \"trigger:trg_broadcast_recipients_after_update\", \"trigger:trg_broadcast_recipients_after_delete\", \"data:deal-status-values\", \"data:message-template-values\", \"data:storage-bucket-settings\", \"data:account-ownership\", \"data:broadcast-counters\"]', 'unknown', '2026-10-30 06:40:37.147', 'Current schema/data postconditions verified; historical execution of migrations 001-044 unknown.');

-- --------------------------------------------------------

--
-- Table structure for table `storage_buckets`
--

DROP TABLE IF EXISTS `storage_buckets`;
CREATE TABLE IF NOT EXISTS `storage_buckets` (
  `id` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `is_public` tinyint(1) NOT NULL DEFAULT '1',
  `file_size_limit` bigint UNSIGNED NOT NULL,
  `allowed_mime_types` json NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `storage_buckets`
--

INSERT INTO `storage_buckets` (`id`, `name`, `is_public`, `file_size_limit`, `allowed_mime_types`, `created_at`) VALUES
('avatars', 'avatars', 1, 2097152, '[\"image/png\", \"image/jpeg\", \"image/webp\", \"image/gif\"]', '2026-10-09 12:23:08.495'),
('flow-media', 'flow-media', 1, 16777216, '[\"image/png\", \"image/jpeg\", \"image/webp\", \"video/mp4\", \"video/3gpp\", \"application/pdf\", \"application/vnd.ms-powerpoint\", \"application/msword\", \"application/vnd.ms-excel\", \"application/vnd.openxmlformats-officedocument.wordprocessingml.document\", \"application/vnd.openxmlformats-officedocument.presentationml.presentation\", \"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\", \"text/plain\"]', '2026-10-09 16:12:11.532');

-- --------------------------------------------------------

--
-- Table structure for table `tags`
--

DROP TABLE IF EXISTS `tags`;
CREATE TABLE IF NOT EXISTS `tags` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `color` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '#3b82f6',
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `fk_tags_user` (`user_id`),
  KEY `idx_tags_account_id` (`account_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `users`
--

DROP TABLE IF EXISTS `users`;
CREATE TABLE IF NOT EXISTS `users` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `email` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `full_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `raw_user_meta_data` json DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `password_hash` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `users`
--

INSERT INTO `users` (`id`, `email`, `full_name`, `raw_user_meta_data`, `created_at`, `updated_at`, `password_hash`) VALUES
('48f790b2-79e8-4beb-93d3-c64e7546607d', 'jini@gmail.com', 'jini', '{\"full_name\": \"jini\"}', '2026-11-01 11:42:20.297', '2026-11-01 11:42:20.297', '$argon2id$v=19$m=65536,p=4,t=3$JM0PjQPeyM4Yj8HnlRBG6w$bxhf4VtgbhN6SztiWV/7eakYi9EIq60ZtO6kSYITZ6s'),
('59369efa-1f58-4805-a6b0-5c3ad2e85ab6', 'iamshafimc@gmail.com', 'Shafi', '{\"full_name\": \"Shafi\"}', '2026-10-28 11:01:01.991', '2026-11-05 12:37:15.817', '$argon2id$v=19$m=65536,p=4,t=3$wr81ynBJa1i+We+UXrTFkA$uehHGMUcH7V27XObFNk22fw3h9LMey2KMLA+pNHHCGA'),
('d5340fcd-0177-4988-ab70-26abef10a2d4', 'aaliyamdigitz@gmail.com', 'aaliya', '{\"full_name\": \"aaliya\"}', '2026-10-12 10:21:30.971', '2026-11-05 12:35:22.119', '$argon2id$v=19$m=65536,p=4,t=3$KOliT9D7/GudQd40k1+YIA$jWmW1SSm7dc16GD/WJ+ETQYkEQGPkiqP+bLVhPoH290'),
('f7290809-6b5d-4dfc-a6bf-4b26a71b9382', 'riyamdigitz@gmail.com', 'sana', '{\"full_name\": \"sana\"}', '2026-10-31 18:13:02.133', '2026-10-31 18:14:06.467', '$argon2id$v=19$m=65536,p=4,t=3$Vs2n+Xdem5C7Q7mLKdKGyA$wnJHnmvFppE3GMfpt5qlT5/cOztnzplabB8uEypK/0Q');

-- --------------------------------------------------------

--
-- Table structure for table `webhook_endpoints`
--

DROP TABLE IF EXISTS `webhook_endpoints`;
CREATE TABLE IF NOT EXISTS `webhook_endpoints` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_by` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `url` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `secret` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `events` json NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `last_delivery_at` datetime(3) DEFAULT NULL,
  `failure_count` int NOT NULL DEFAULT '0',
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_webhook_endpoints_account_id` (`account_id`),
  KEY `idx_webhook_endpoints_account_active` (`account_id`,`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `whatsapp_config`
--

DROP TABLE IF EXISTS `whatsapp_config`;
CREATE TABLE IF NOT EXISTS `whatsapp_config` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `phone_number_id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `waba_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `access_token` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `verify_token` text COLLATE utf8mb4_unicode_ci,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'disconnected',
  `connected_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `registered_at` datetime(3) DEFAULT NULL,
  `subscribed_apps_at` datetime(3) DEFAULT NULL,
  `last_registration_error` text COLLATE utf8mb4_unicode_ci,
  `account_id` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mirror_inbound_media` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_whatsapp_config_user` (`user_id`),
  UNIQUE KEY `uq_whatsapp_config_phone_number_id` (`phone_number_id`),
  KEY `idx_whatsapp_config_registered_at` (`registered_at`),
  KEY `idx_whatsapp_config_account_id` (`account_id`)
) ;

--
-- Triggers `whatsapp_config`
--
DROP TRIGGER IF EXISTS `set_updated_at_whatsapp_config`;
DELIMITER $$
CREATE TRIGGER `set_updated_at_whatsapp_config` BEFORE UPDATE ON `whatsapp_config` FOR EACH ROW BEGIN
    SET NEW.updated_at = CURRENT_TIMESTAMP(3);
END
$$
DELIMITER ;

--
-- Indexes for dumped tables
--

--
-- Indexes for table `ai_knowledge_chunks`
--
ALTER TABLE `ai_knowledge_chunks` ADD FULLTEXT KEY `ft_ai_knowledge_chunks_content` (`content`);

--
-- Constraints for dumped tables
--

--
-- Constraints for table `accounts`
--
ALTER TABLE `accounts`
  ADD CONSTRAINT `fk_accounts_owner` FOREIGN KEY (`owner_user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT;

--
-- Constraints for table `account_invitations`
--
ALTER TABLE `account_invitations`
  ADD CONSTRAINT `fk_account_invitations_accepted_by` FOREIGN KEY (`accepted_by_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `fk_account_invitations_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_account_invitations_created_by` FOREIGN KEY (`created_by_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `account_menu_visibility`
--
ALTER TABLE `account_menu_visibility`
  ADD CONSTRAINT `fk_account_menu_visibility_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_account_menu_visibility_updated_by` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `api_keys`
--
ALTER TABLE `api_keys`
  ADD CONSTRAINT `fk_api_keys_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_api_keys_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `auth_action_tokens`
--
ALTER TABLE `auth_action_tokens`
  ADD CONSTRAINT `fk_auth_action_tokens_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `auth_email_changes`
--
ALTER TABLE `auth_email_changes`
  ADD CONSTRAINT `fk_auth_email_changes_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `auth_sessions`
--
ALTER TABLE `auth_sessions`
  ADD CONSTRAINT `fk_auth_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `automations`
--
ALTER TABLE `automations`
  ADD CONSTRAINT `fk_automations_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_automations_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `automation_logs`
--
ALTER TABLE `automation_logs`
  ADD CONSTRAINT `fk_automation_logs_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_automation_logs_automation` FOREIGN KEY (`automation_id`) REFERENCES `automations` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_automation_logs_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `fk_automation_logs_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `automation_pending_executions`
--
ALTER TABLE `automation_pending_executions`
  ADD CONSTRAINT `fk_automation_pending_automation` FOREIGN KEY (`automation_id`) REFERENCES `automations` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_automation_pending_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `fk_automation_pending_executions_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_automation_pending_log` FOREIGN KEY (`log_id`) REFERENCES `automation_logs` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_automation_pending_parent_step` FOREIGN KEY (`parent_step_id`) REFERENCES `automation_steps` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `fk_automation_pending_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `automation_steps`
--
ALTER TABLE `automation_steps`
  ADD CONSTRAINT `fk_automation_steps_automation` FOREIGN KEY (`automation_id`) REFERENCES `automations` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_automation_steps_parent` FOREIGN KEY (`parent_step_id`) REFERENCES `automation_steps` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `broadcasts`
--
ALTER TABLE `broadcasts`
  ADD CONSTRAINT `fk_broadcasts_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_broadcasts_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `broadcast_recipients`
--
ALTER TABLE `broadcast_recipients`
  ADD CONSTRAINT `fk_broadcast_recipients_broadcast` FOREIGN KEY (`broadcast_id`) REFERENCES `broadcasts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_broadcast_recipients_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `contacts`
--
ALTER TABLE `contacts`
  ADD CONSTRAINT `fk_contacts_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_contacts_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `contact_custom_values`
--
ALTER TABLE `contact_custom_values`
  ADD CONSTRAINT `fk_custom_values_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_custom_values_field` FOREIGN KEY (`custom_field_id`) REFERENCES `custom_fields` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `contact_notes`
--
ALTER TABLE `contact_notes`
  ADD CONSTRAINT `fk_contact_notes_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_contact_notes_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_contact_notes_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `contact_tags`
--
ALTER TABLE `contact_tags`
  ADD CONSTRAINT `fk_contact_tags_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_contact_tags_tag` FOREIGN KEY (`tag_id`) REFERENCES `tags` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `conversations`
--
ALTER TABLE `conversations`
  ADD CONSTRAINT `fk_conversations_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_conversations_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_conversations_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `custom_fields`
--
ALTER TABLE `custom_fields`
  ADD CONSTRAINT `fk_custom_fields_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_custom_fields_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `deals`
--
ALTER TABLE `deals`
  ADD CONSTRAINT `fk_deals_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_deals_assigned_to` FOREIGN KEY (`assigned_to`) REFERENCES `profiles` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `fk_deals_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `fk_deals_conversation` FOREIGN KEY (`conversation_id`) REFERENCES `conversations` (`id`),
  ADD CONSTRAINT `fk_deals_pipeline` FOREIGN KEY (`pipeline_id`) REFERENCES `pipelines` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_deals_stage` FOREIGN KEY (`stage_id`) REFERENCES `pipeline_stages` (`id`),
  ADD CONSTRAINT `fk_deals_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `flows`
--
ALTER TABLE `flows`
  ADD CONSTRAINT `fk_flows_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_flows_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `flow_nodes`
--
ALTER TABLE `flow_nodes`
  ADD CONSTRAINT `fk_flow_nodes_flow` FOREIGN KEY (`flow_id`) REFERENCES `flows` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `flow_runs`
--
ALTER TABLE `flow_runs`
  ADD CONSTRAINT `fk_flow_runs_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_flow_runs_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE RESTRICT,
  ADD CONSTRAINT `fk_flow_runs_conversation` FOREIGN KEY (`conversation_id`) REFERENCES `conversations` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `fk_flow_runs_flow` FOREIGN KEY (`flow_id`) REFERENCES `flows` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_flow_runs_prompt_message` FOREIGN KEY (`last_prompt_message_id`) REFERENCES `messages` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `fk_flow_runs_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `flow_run_events`
--
ALTER TABLE `flow_run_events`
  ADD CONSTRAINT `fk_flow_run_events_run` FOREIGN KEY (`flow_run_id`) REFERENCES `flow_runs` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `messages`
--
ALTER TABLE `messages`
  ADD CONSTRAINT `fk_messages_conversation` FOREIGN KEY (`conversation_id`) REFERENCES `conversations` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_messages_reply_to` FOREIGN KEY (`reply_to_message_id`) REFERENCES `messages` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `message_reactions`
--
ALTER TABLE `message_reactions`
  ADD CONSTRAINT `fk_message_reactions_conversation` FOREIGN KEY (`conversation_id`) REFERENCES `conversations` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_message_reactions_message` FOREIGN KEY (`message_id`) REFERENCES `messages` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `message_templates`
--
ALTER TABLE `message_templates`
  ADD CONSTRAINT `fk_message_templates_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_templates_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `pipelines`
--
ALTER TABLE `pipelines`
  ADD CONSTRAINT `fk_pipelines_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_pipelines_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `pipeline_stages`
--
ALTER TABLE `pipeline_stages`
  ADD CONSTRAINT `fk_pipeline_stages_pipeline` FOREIGN KEY (`pipeline_id`) REFERENCES `pipelines` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `profiles`
--
ALTER TABLE `profiles`
  ADD CONSTRAINT `fk_profiles_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_profiles_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `tags`
--
ALTER TABLE `tags`
  ADD CONSTRAINT `fk_tags_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_tags_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `whatsapp_config`
--
ALTER TABLE `whatsapp_config`
  ADD CONSTRAINT `fk_whatsapp_config_account` FOREIGN KEY (`account_id`) REFERENCES `accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_whatsapp_config_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
