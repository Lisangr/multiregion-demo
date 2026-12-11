#!/bin/bash
EVENT_ID="evt_test_$(date +%s)"
URL="http://localhost:8080/ru/wc-api/webhook"

echo "Sending first webhook..."
curl -s -X POST $URL -H "Content-Type: application/json" \
  -d "{\"event_id\": \"$EVENT_ID\", \"status\": \"succeeded\"}"
echo -e "\n"

echo "Sending duplicate webhook (should be ignored)..."
curl -s -X POST $URL -H "Content-Type: application/json" \
  -d "{\"event_id\": \"$EVENT_ID\", \"status\": \"succeeded\"}"
echo -e "\n"