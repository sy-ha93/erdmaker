--
-- PostgreSQL database dump
--

\restrict xJBTgQHjRBkZ3ExXhPkZsqcjMGTx2W0BuSrGTC1DZ7YlLaldu1vVapcQPPw7OdV

-- Dumped from database version 17.11 (Debian 17.11-1.pgdg13+2)
-- Dumped by pg_dump version 17.11 (Debian 17.11-1.pgdg13+2)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: ADDRESS; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public."ADDRESS" (
    "ADDR_NO" bigint NOT NULL,
    "CUST_NO" bigint NOT NULL,
    "ZIP_CD" character varying(10),
    "ADDR" character varying(200) NOT NULL
);


ALTER TABLE public."ADDRESS" OWNER TO postgres;

--
-- Name: TABLE "ADDRESS"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public."ADDRESS" IS '주소';


--
-- Name: COLUMN "ADDRESS"."ADDR_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ADDRESS"."ADDR_NO" IS '주소번호';


--
-- Name: COLUMN "ADDRESS"."CUST_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ADDRESS"."CUST_NO" IS '고객번호';


--
-- Name: COLUMN "ADDRESS"."ZIP_CD"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ADDRESS"."ZIP_CD" IS '우편번호';


--
-- Name: COLUMN "ADDRESS"."ADDR"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ADDRESS"."ADDR" IS '주소';


--
-- Name: CATEGORY; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public."CATEGORY" (
    "CTGR_NO" bigint NOT NULL,
    "CTGR_NM" character varying(100) NOT NULL,
    "PARENT_CTGR_NO" bigint
);


ALTER TABLE public."CATEGORY" OWNER TO postgres;

--
-- Name: TABLE "CATEGORY"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public."CATEGORY" IS '카테고리';


--
-- Name: COLUMN "CATEGORY"."CTGR_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."CATEGORY"."CTGR_NO" IS '카테고리번호';


--
-- Name: COLUMN "CATEGORY"."CTGR_NM"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."CATEGORY"."CTGR_NM" IS '카테고리명';


--
-- Name: COLUMN "CATEGORY"."PARENT_CTGR_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."CATEGORY"."PARENT_CTGR_NO" IS '상위카테고리번호';


--
-- Name: CORPORATE_CUSTOMER; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public."CORPORATE_CUSTOMER" (
    "CUST_NO" bigint NOT NULL,
    "BIZ_REG_NO" character varying(10) NOT NULL
);


ALTER TABLE public."CORPORATE_CUSTOMER" OWNER TO postgres;

--
-- Name: TABLE "CORPORATE_CUSTOMER"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public."CORPORATE_CUSTOMER" IS '법인고객';


--
-- Name: COLUMN "CORPORATE_CUSTOMER"."CUST_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."CORPORATE_CUSTOMER"."CUST_NO" IS '고객번호';


--
-- Name: COLUMN "CORPORATE_CUSTOMER"."BIZ_REG_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."CORPORATE_CUSTOMER"."BIZ_REG_NO" IS '사업자등록번호';


--
-- Name: CUSTOMER; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public."CUSTOMER" (
    "CUST_NO" bigint NOT NULL,
    "CUST_NM" character varying(100) NOT NULL,
    "CUST_TYPE_CD" character varying(1) NOT NULL,
    "EMAIL" character varying(320)
);


ALTER TABLE public."CUSTOMER" OWNER TO postgres;

--
-- Name: TABLE "CUSTOMER"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public."CUSTOMER" IS '고객';


--
-- Name: COLUMN "CUSTOMER"."CUST_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."CUSTOMER"."CUST_NO" IS '고객번호';


--
-- Name: COLUMN "CUSTOMER"."CUST_NM"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."CUSTOMER"."CUST_NM" IS '고객명';


--
-- Name: COLUMN "CUSTOMER"."CUST_TYPE_CD"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."CUSTOMER"."CUST_TYPE_CD" IS '고객유형코드';


--
-- Name: COLUMN "CUSTOMER"."EMAIL"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."CUSTOMER"."EMAIL" IS '이메일';


--
-- Name: ORDERS; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public."ORDERS" (
    "ORD_NO" bigint NOT NULL,
    "CUST_NO" bigint NOT NULL,
    "SHIP_ADDR_NO" bigint NOT NULL,
    "BILL_ADDR_NO" bigint,
    "ORD_DTM" timestamp without time zone NOT NULL,
    "CREATED_AT" timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."ORDERS" OWNER TO postgres;

--
-- Name: TABLE "ORDERS"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public."ORDERS" IS '주문';


--
-- Name: COLUMN "ORDERS"."ORD_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ORDERS"."ORD_NO" IS '주문번호';


--
-- Name: COLUMN "ORDERS"."CUST_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ORDERS"."CUST_NO" IS '고객번호';


--
-- Name: COLUMN "ORDERS"."SHIP_ADDR_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ORDERS"."SHIP_ADDR_NO" IS '배송주소번호';


--
-- Name: COLUMN "ORDERS"."BILL_ADDR_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ORDERS"."BILL_ADDR_NO" IS '청구주소번호';


--
-- Name: COLUMN "ORDERS"."ORD_DTM"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ORDERS"."ORD_DTM" IS '주문일시';


--
-- Name: COLUMN "ORDERS"."CREATED_AT"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ORDERS"."CREATED_AT" IS '생성일시';


--
-- Name: ORDER_ITEM; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public."ORDER_ITEM" (
    "ORD_NO" bigint NOT NULL,
    "LINE_NO" integer NOT NULL,
    "PROD_NO" bigint NOT NULL,
    "QTY" integer DEFAULT 1 NOT NULL,
    "UNIT_PRICE" numeric(15,2) NOT NULL
);


ALTER TABLE public."ORDER_ITEM" OWNER TO postgres;

--
-- Name: TABLE "ORDER_ITEM"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public."ORDER_ITEM" IS '주문항목';


--
-- Name: COLUMN "ORDER_ITEM"."ORD_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ORDER_ITEM"."ORD_NO" IS '주문번호';


--
-- Name: COLUMN "ORDER_ITEM"."LINE_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ORDER_ITEM"."LINE_NO" IS '항목순번';


--
-- Name: COLUMN "ORDER_ITEM"."PROD_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ORDER_ITEM"."PROD_NO" IS '상품번호';


--
-- Name: COLUMN "ORDER_ITEM"."QTY"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ORDER_ITEM"."QTY" IS '수량';


--
-- Name: COLUMN "ORDER_ITEM"."UNIT_PRICE"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."ORDER_ITEM"."UNIT_PRICE" IS '단가';


--
-- Name: PERSONAL_CUSTOMER; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public."PERSONAL_CUSTOMER" (
    "CUST_NO" bigint NOT NULL,
    "BIRTH_DT" date
);


ALTER TABLE public."PERSONAL_CUSTOMER" OWNER TO postgres;

--
-- Name: TABLE "PERSONAL_CUSTOMER"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public."PERSONAL_CUSTOMER" IS '개인고객';


--
-- Name: COLUMN "PERSONAL_CUSTOMER"."CUST_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."PERSONAL_CUSTOMER"."CUST_NO" IS '고객번호';


--
-- Name: COLUMN "PERSONAL_CUSTOMER"."BIRTH_DT"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."PERSONAL_CUSTOMER"."BIRTH_DT" IS '생년월일';


--
-- Name: PRODUCT; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public."PRODUCT" (
    "PROD_NO" bigint NOT NULL,
    "PROD_NM" character varying(100) NOT NULL,
    "CTGR_NO" bigint NOT NULL,
    "PRICE" numeric(15,2) NOT NULL,
    "SPEC" jsonb
);


ALTER TABLE public."PRODUCT" OWNER TO postgres;

--
-- Name: TABLE "PRODUCT"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public."PRODUCT" IS '상품';


--
-- Name: COLUMN "PRODUCT"."PROD_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."PRODUCT"."PROD_NO" IS '상품번호';


--
-- Name: COLUMN "PRODUCT"."PROD_NM"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."PRODUCT"."PROD_NM" IS '상품명';


--
-- Name: COLUMN "PRODUCT"."CTGR_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."PRODUCT"."CTGR_NO" IS '카테고리번호';


--
-- Name: COLUMN "PRODUCT"."PRICE"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."PRODUCT"."PRICE" IS '판매가';


--
-- Name: COLUMN "PRODUCT"."SPEC"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."PRODUCT"."SPEC" IS '상품사양';


--
-- Name: PRODUCT_TAG; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public."PRODUCT_TAG" (
    "PROD_NO" bigint NOT NULL,
    "TAG_NO" bigint NOT NULL
);


ALTER TABLE public."PRODUCT_TAG" OWNER TO postgres;

--
-- Name: TABLE "PRODUCT_TAG"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public."PRODUCT_TAG" IS '상품태그';


--
-- Name: COLUMN "PRODUCT_TAG"."PROD_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."PRODUCT_TAG"."PROD_NO" IS '상품번호';


--
-- Name: COLUMN "PRODUCT_TAG"."TAG_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."PRODUCT_TAG"."TAG_NO" IS '태그번호';


--
-- Name: TAG; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public."TAG" (
    "TAG_NO" bigint NOT NULL,
    "TAG_NM" character varying(100) NOT NULL
);


ALTER TABLE public."TAG" OWNER TO postgres;

--
-- Name: TABLE "TAG"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public."TAG" IS '태그';


--
-- Name: COLUMN "TAG"."TAG_NO"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."TAG"."TAG_NO" IS '태그번호';


--
-- Name: COLUMN "TAG"."TAG_NM"; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public."TAG"."TAG_NM" IS '태그명';


--
-- Name: ADDRESS ADDRESS_pk; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."ADDRESS"
    ADD CONSTRAINT "ADDRESS_pk" PRIMARY KEY ("ADDR_NO");


--
-- Name: CATEGORY CATEGORY_pk; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."CATEGORY"
    ADD CONSTRAINT "CATEGORY_pk" PRIMARY KEY ("CTGR_NO");


--
-- Name: CORPORATE_CUSTOMER CORPORATE_CUSTOMER_ak_biz_reg_no; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."CORPORATE_CUSTOMER"
    ADD CONSTRAINT "CORPORATE_CUSTOMER_ak_biz_reg_no" UNIQUE ("BIZ_REG_NO");


--
-- Name: CORPORATE_CUSTOMER CORPORATE_CUSTOMER_pk; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."CORPORATE_CUSTOMER"
    ADD CONSTRAINT "CORPORATE_CUSTOMER_pk" PRIMARY KEY ("CUST_NO");


--
-- Name: ORDERS ORDERS_pk; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."ORDERS"
    ADD CONSTRAINT "ORDERS_pk" PRIMARY KEY ("ORD_NO");


--
-- Name: ORDER_ITEM ORDER_ITEM_pk; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."ORDER_ITEM"
    ADD CONSTRAINT "ORDER_ITEM_pk" PRIMARY KEY ("ORD_NO", "LINE_NO");


--
-- Name: PERSONAL_CUSTOMER PERSONAL_CUSTOMER_pk; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."PERSONAL_CUSTOMER"
    ADD CONSTRAINT "PERSONAL_CUSTOMER_pk" PRIMARY KEY ("CUST_NO");


--
-- Name: CUSTOMER PK_CUSTOMER; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."CUSTOMER"
    ADD CONSTRAINT "PK_CUSTOMER" PRIMARY KEY ("CUST_NO");


--
-- Name: PRODUCT_TAG PRODUCT_TAG_pk; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."PRODUCT_TAG"
    ADD CONSTRAINT "PRODUCT_TAG_pk" PRIMARY KEY ("PROD_NO", "TAG_NO");


--
-- Name: PRODUCT PRODUCT_pk; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."PRODUCT"
    ADD CONSTRAINT "PRODUCT_pk" PRIMARY KEY ("PROD_NO");


--
-- Name: TAG TAG_ak_tag_nm; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."TAG"
    ADD CONSTRAINT "TAG_ak_tag_nm" UNIQUE ("TAG_NM");


--
-- Name: TAG TAG_pk; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."TAG"
    ADD CONSTRAINT "TAG_pk" PRIMARY KEY ("TAG_NO");


--
-- Name: CUSTOMER UK_CUSTOMER_EMAIL; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."CUSTOMER"
    ADD CONSTRAINT "UK_CUSTOMER_EMAIL" UNIQUE ("EMAIL");


--
-- Name: IX_ORDERS_CUST_DTM; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX "IX_ORDERS_CUST_DTM" ON public."ORDERS" USING btree ("CUST_NO", "ORD_DTM");


--
-- Name: ADDRESS ADDRESS_customer_has_address; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."ADDRESS"
    ADD CONSTRAINT "ADDRESS_customer_has_address" FOREIGN KEY ("CUST_NO") REFERENCES public."CUSTOMER"("CUST_NO") ON DELETE CASCADE;


--
-- Name: CATEGORY CATEGORY_category_has_subcategory; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."CATEGORY"
    ADD CONSTRAINT "CATEGORY_category_has_subcategory" FOREIGN KEY ("PARENT_CTGR_NO") REFERENCES public."CATEGORY"("CTGR_NO");


--
-- Name: CORPORATE_CUSTOMER CORPORATE_CUSTOMER_customer_is_corporate; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."CORPORATE_CUSTOMER"
    ADD CONSTRAINT "CORPORATE_CUSTOMER_customer_is_corporate" FOREIGN KEY ("CUST_NO") REFERENCES public."CUSTOMER"("CUST_NO");


--
-- Name: ORDERS FK_ORDERS_CUSTOMER; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."ORDERS"
    ADD CONSTRAINT "FK_ORDERS_CUSTOMER" FOREIGN KEY ("CUST_NO") REFERENCES public."CUSTOMER"("CUST_NO") ON UPDATE RESTRICT ON DELETE RESTRICT;


--
-- Name: ORDERS ORDERS_order_bills_to; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."ORDERS"
    ADD CONSTRAINT "ORDERS_order_bills_to" FOREIGN KEY ("BILL_ADDR_NO") REFERENCES public."ADDRESS"("ADDR_NO") ON DELETE SET NULL;


--
-- Name: ORDERS ORDERS_order_ships_to; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."ORDERS"
    ADD CONSTRAINT "ORDERS_order_ships_to" FOREIGN KEY ("SHIP_ADDR_NO") REFERENCES public."ADDRESS"("ADDR_NO");


--
-- Name: ORDER_ITEM ORDER_ITEM_order_contains_item; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."ORDER_ITEM"
    ADD CONSTRAINT "ORDER_ITEM_order_contains_item" FOREIGN KEY ("ORD_NO") REFERENCES public."ORDERS"("ORD_NO") ON DELETE CASCADE;


--
-- Name: ORDER_ITEM ORDER_ITEM_product_ordered_as_item; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."ORDER_ITEM"
    ADD CONSTRAINT "ORDER_ITEM_product_ordered_as_item" FOREIGN KEY ("PROD_NO") REFERENCES public."PRODUCT"("PROD_NO");


--
-- Name: PERSONAL_CUSTOMER PERSONAL_CUSTOMER_customer_is_personal; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."PERSONAL_CUSTOMER"
    ADD CONSTRAINT "PERSONAL_CUSTOMER_customer_is_personal" FOREIGN KEY ("CUST_NO") REFERENCES public."CUSTOMER"("CUST_NO");


--
-- Name: PRODUCT_TAG PRODUCT_TAG_product_tag_product; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."PRODUCT_TAG"
    ADD CONSTRAINT "PRODUCT_TAG_product_tag_product" FOREIGN KEY ("PROD_NO") REFERENCES public."PRODUCT"("PROD_NO") ON DELETE CASCADE;


--
-- Name: PRODUCT_TAG PRODUCT_TAG_product_tag_tag; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."PRODUCT_TAG"
    ADD CONSTRAINT "PRODUCT_TAG_product_tag_tag" FOREIGN KEY ("TAG_NO") REFERENCES public."TAG"("TAG_NO") ON DELETE CASCADE;


--
-- Name: PRODUCT PRODUCT_category_classifies_product; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public."PRODUCT"
    ADD CONSTRAINT "PRODUCT_category_classifies_product" FOREIGN KEY ("CTGR_NO") REFERENCES public."CATEGORY"("CTGR_NO");


--
-- PostgreSQL database dump complete
--

\unrestrict xJBTgQHjRBkZ3ExXhPkZsqcjMGTx2W0BuSrGTC1DZ7YlLaldu1vVapcQPPw7OdV

