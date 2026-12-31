from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_receive_stock():
    response = client.post("/stocks/A-001/receive", json={"quantity": 5})
    assert response.status_code == 200
