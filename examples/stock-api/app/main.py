"""在庫の API。"""

from fastapi import Depends, FastAPI
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import service
from app.database import get_session

app = FastAPI()


class ReceiveRequest(BaseModel):
    quantity: int


@app.get("/stocks")
def list_stocks(session: Session = Depends(get_session)):
    return service.list_stock(session)


@app.post("/stocks/{product_code}/receive")
def receive_stock(product_code: str, request: ReceiveRequest, session: Session = Depends(get_session)):
    service.receive(session, product_code, request.quantity)
