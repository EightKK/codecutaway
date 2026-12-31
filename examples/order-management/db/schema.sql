CREATE TABLE product (
    product_code  varchar(20)   PRIMARY KEY,
    product_name  varchar(100)  NOT NULL,
    unit_price    numeric(12,2) NOT NULL
);
COMMENT ON TABLE product IS '品目';
COMMENT ON COLUMN product.product_code IS '品目コード';
COMMENT ON COLUMN product.product_name IS '品目名';
COMMENT ON COLUMN product.unit_price IS '単価';

CREATE TABLE stock (
    product_code  varchar(20) PRIMARY KEY REFERENCES product (product_code),
    quantity      integer     NOT NULL
);
COMMENT ON TABLE stock IS '在庫';
COMMENT ON COLUMN stock.product_code IS '品目コード';
COMMENT ON COLUMN stock.quantity IS '在庫数';

CREATE TABLE sales_order (
    order_id       bigserial    PRIMARY KEY,
    customer_name  varchar(100) NOT NULL,
    product_code   varchar(20)  NOT NULL REFERENCES product (product_code),
    quantity       integer      NOT NULL,
    amount         numeric(14,2) NOT NULL,
    status         varchar(10)  NOT NULL CHECK (status IN ('RECEIVED', 'SHIPPED', 'CANCELLED')),
    shipped_at     timestamptz
);
COMMENT ON TABLE sales_order IS '受注';
COMMENT ON COLUMN sales_order.order_id IS '受注番号';
COMMENT ON COLUMN sales_order.customer_name IS '得意先名';
COMMENT ON COLUMN sales_order.product_code IS '品目コード';
COMMENT ON COLUMN sales_order.quantity IS '受注数';
COMMENT ON COLUMN sales_order.amount IS '金額';
COMMENT ON COLUMN sales_order.status IS '状態';
COMMENT ON COLUMN sales_order.shipped_at IS '出荷日時';

CREATE VIEW order_list AS
SELECT o.order_id, o.customer_name, p.product_name, o.quantity, o.amount, o.status
  FROM sales_order o
  JOIN product p ON p.product_code = o.product_code;
COMMENT ON VIEW order_list IS '受注一覧';
