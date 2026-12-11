import time
import unittest
import requests

class TestShopDeployment(unittest.TestCase):
    BASE_URL = "http://localhost:8080"

    def test_ru_contour_health(self):
        response = requests.get(f"{self.BASE_URL}/ru/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json().get("region"), "RU-CONTOUR")

    def test_int_contour_health(self):
        response = requests.get(f"{self.BASE_URL}/int/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json().get("region"), "INT-CONTOUR")

    def test_webhook_idempotency(self):
        event_id = f"evt_test_{int(time.time() * 1000)}"
        payload = {"event_id": event_id, "status": "succeeded"}
        url = f"{self.BASE_URL}/ru/wc-api/webhook"

        # 1-й запрос: должен записаться в MySQL и вернуть paid
        resp1 = requests.post(url, json=payload)
        self.assertEqual(resp1.status_code, 200)
        self.assertEqual(resp1.json().get("result"), "paid")

        # 2-й запрос с тем же event_id: должен вернуть duplicate_ignored
        resp2 = requests.post(url, json=payload)
        self.assertEqual(resp2.status_code, 200)
        self.assertEqual(resp2.json().get("result"), "duplicate_ignored")

if __name__ == '__main__':
    unittest.main()