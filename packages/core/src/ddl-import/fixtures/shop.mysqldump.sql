-- MySQL dump 10.13  Distrib 8.4.13, for Linux (x86_64)
--
-- Host: localhost    Database: erdmaker_1ad4b3f649e8
-- ------------------------------------------------------
-- Server version	8.4.13

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Table structure for table `ADDRESS`
--

DROP TABLE IF EXISTS `ADDRESS`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ADDRESS` (
  `ADDR_NO` bigint NOT NULL COMMENT '주소번호',
  `CUST_NO` bigint NOT NULL COMMENT '고객번호',
  `ZIP_CD` varchar(10) DEFAULT NULL COMMENT '우편번호',
  `ADDR` varchar(200) NOT NULL COMMENT '주소',
  PRIMARY KEY (`ADDR_NO`),
  KEY `ADDRESS_customer_has_address` (`CUST_NO`),
  CONSTRAINT `ADDRESS_customer_has_address` FOREIGN KEY (`CUST_NO`) REFERENCES `CUSTOMER` (`CUST_NO`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='주소';
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `CATEGORY`
--

DROP TABLE IF EXISTS `CATEGORY`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `CATEGORY` (
  `CTGR_NO` bigint NOT NULL COMMENT '카테고리번호',
  `CTGR_NM` varchar(100) NOT NULL COMMENT '카테고리명',
  `PARENT_CTGR_NO` bigint DEFAULT NULL COMMENT '상위카테고리번호',
  PRIMARY KEY (`CTGR_NO`),
  KEY `CATEGORY_category_has_subcategory` (`PARENT_CTGR_NO`),
  CONSTRAINT `CATEGORY_category_has_subcategory` FOREIGN KEY (`PARENT_CTGR_NO`) REFERENCES `CATEGORY` (`CTGR_NO`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='카테고리';
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `CORPORATE_CUSTOMER`
--

DROP TABLE IF EXISTS `CORPORATE_CUSTOMER`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `CORPORATE_CUSTOMER` (
  `CUST_NO` bigint NOT NULL COMMENT '고객번호',
  `BIZ_REG_NO` varchar(10) NOT NULL COMMENT '사업자등록번호',
  PRIMARY KEY (`CUST_NO`),
  UNIQUE KEY `CORPORATE_CUSTOMER_ak_biz_reg_no` (`BIZ_REG_NO`),
  CONSTRAINT `CORPORATE_CUSTOMER_customer_is_corporate` FOREIGN KEY (`CUST_NO`) REFERENCES `CUSTOMER` (`CUST_NO`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='법인고객';
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `CUSTOMER`
--

DROP TABLE IF EXISTS `CUSTOMER`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `CUSTOMER` (
  `CUST_NO` bigint NOT NULL COMMENT '고객번호',
  `CUST_NM` varchar(100) NOT NULL COMMENT '고객명',
  `CUST_TYPE_CD` varchar(1) NOT NULL COMMENT '고객유형코드',
  `EMAIL` varchar(320) DEFAULT NULL COMMENT '이메일',
  PRIMARY KEY (`CUST_NO`),
  UNIQUE KEY `UK_CUSTOMER_EMAIL` (`EMAIL`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='고객';
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `ORDERS`
--

DROP TABLE IF EXISTS `ORDERS`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ORDERS` (
  `ORD_NO` bigint NOT NULL COMMENT '주문번호',
  `CUST_NO` bigint NOT NULL COMMENT '고객번호',
  `SHIP_ADDR_NO` bigint NOT NULL COMMENT '배송주소번호',
  `BILL_ADDR_NO` bigint DEFAULT NULL COMMENT '청구주소번호',
  `ORD_DTM` datetime NOT NULL COMMENT '주문일시',
  `CREATED_AT` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '생성일시',
  PRIMARY KEY (`ORD_NO`),
  KEY `IX_ORDERS_CUST_DTM` (`CUST_NO`,`ORD_DTM`),
  KEY `ORDERS_order_bills_to` (`BILL_ADDR_NO`),
  KEY `ORDERS_order_ships_to` (`SHIP_ADDR_NO`),
  CONSTRAINT `FK_ORDERS_CUSTOMER` FOREIGN KEY (`CUST_NO`) REFERENCES `CUSTOMER` (`CUST_NO`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `ORDERS_order_bills_to` FOREIGN KEY (`BILL_ADDR_NO`) REFERENCES `ADDRESS` (`ADDR_NO`) ON DELETE SET NULL,
  CONSTRAINT `ORDERS_order_ships_to` FOREIGN KEY (`SHIP_ADDR_NO`) REFERENCES `ADDRESS` (`ADDR_NO`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='주문';
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `ORDER_ITEM`
--

DROP TABLE IF EXISTS `ORDER_ITEM`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ORDER_ITEM` (
  `ORD_NO` bigint NOT NULL COMMENT '주문번호',
  `LINE_NO` int NOT NULL COMMENT '항목순번',
  `PROD_NO` bigint NOT NULL COMMENT '상품번호',
  `QTY` int NOT NULL DEFAULT '1' COMMENT '수량',
  `UNIT_PRICE` decimal(15,2) NOT NULL COMMENT '단가',
  PRIMARY KEY (`ORD_NO`,`LINE_NO`),
  KEY `ORDER_ITEM_product_ordered_as_item` (`PROD_NO`),
  CONSTRAINT `ORDER_ITEM_order_contains_item` FOREIGN KEY (`ORD_NO`) REFERENCES `ORDERS` (`ORD_NO`) ON DELETE CASCADE,
  CONSTRAINT `ORDER_ITEM_product_ordered_as_item` FOREIGN KEY (`PROD_NO`) REFERENCES `PRODUCT` (`PROD_NO`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='주문항목';
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `PERSONAL_CUSTOMER`
--

DROP TABLE IF EXISTS `PERSONAL_CUSTOMER`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `PERSONAL_CUSTOMER` (
  `CUST_NO` bigint NOT NULL COMMENT '고객번호',
  `BIRTH_DT` date DEFAULT NULL COMMENT '생년월일',
  PRIMARY KEY (`CUST_NO`),
  CONSTRAINT `PERSONAL_CUSTOMER_customer_is_personal` FOREIGN KEY (`CUST_NO`) REFERENCES `CUSTOMER` (`CUST_NO`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='개인고객';
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `PRODUCT`
--

DROP TABLE IF EXISTS `PRODUCT`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `PRODUCT` (
  `PROD_NO` bigint NOT NULL COMMENT '상품번호',
  `PROD_NM` varchar(100) NOT NULL COMMENT '상품명',
  `CTGR_NO` bigint NOT NULL COMMENT '카테고리번호',
  `PRICE` decimal(15,2) NOT NULL COMMENT '판매가',
  `SPEC` json DEFAULT NULL COMMENT '상품사양',
  PRIMARY KEY (`PROD_NO`),
  KEY `PRODUCT_category_classifies_product` (`CTGR_NO`),
  CONSTRAINT `PRODUCT_category_classifies_product` FOREIGN KEY (`CTGR_NO`) REFERENCES `CATEGORY` (`CTGR_NO`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='상품';
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `PRODUCT_TAG`
--

DROP TABLE IF EXISTS `PRODUCT_TAG`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `PRODUCT_TAG` (
  `PROD_NO` bigint NOT NULL COMMENT '상품번호',
  `TAG_NO` bigint NOT NULL COMMENT '태그번호',
  PRIMARY KEY (`PROD_NO`,`TAG_NO`),
  KEY `PRODUCT_TAG_product_tag_tag` (`TAG_NO`),
  CONSTRAINT `PRODUCT_TAG_product_tag_product` FOREIGN KEY (`PROD_NO`) REFERENCES `PRODUCT` (`PROD_NO`) ON DELETE CASCADE,
  CONSTRAINT `PRODUCT_TAG_product_tag_tag` FOREIGN KEY (`TAG_NO`) REFERENCES `TAG` (`TAG_NO`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='상품태그';
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `TAG`
--

DROP TABLE IF EXISTS `TAG`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `TAG` (
  `TAG_NO` bigint NOT NULL COMMENT '태그번호',
  `TAG_NM` varchar(100) NOT NULL COMMENT '태그명',
  PRIMARY KEY (`TAG_NO`),
  UNIQUE KEY `TAG_ak_tag_nm` (`TAG_NM`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='태그';
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2026-11-30 17:37:18
