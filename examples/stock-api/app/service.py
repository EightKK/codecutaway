"""在庫の入庫と一覧。"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Stock


def list_stock(session: Session) -> list[Stock]:
    return list(session.scalars(select(Stock).where(Stock.quantity > 0)))


def receive(session: Session, product_code: str, quantity: int) -> None:
    """入庫する。在庫がない品目は、在庫を登録する。"""
    stock = session.get(Stock, product_code)
    if stock is None:
        session.add(Stock(product_code=product_code, quantity=quantity, status="AVAILABLE"))
    else:
        stock.quantity += quantity
    session.commit()
