CREATE TABLE lot (
    lot_no varchar(20) PRIMARY KEY,
    item_code varchar(20) NOT NULL,
    status varchar(10) NOT NULL,
    quantity integer NOT NULL
);
COMMENT ON TABLE lot IS 'ロット';

CREATE TABLE inspection (
    inspection_id bigint PRIMARY KEY,
    lot_no varchar(20) NOT NULL REFERENCES lot (lot_no),
    result varchar(10) NOT NULL
);
COMMENT ON TABLE inspection IS '検査実績';
