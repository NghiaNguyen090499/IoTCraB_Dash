/**
 * @nhom     : cuaLot-system / Dashboard / Hooks
 * @chucnang : Hook MQTT — kết nối WebSocket broker, subscribe topics, parse sensor data
 *             Trả về dữ liệu realtime: sensorData, cameraImage, deviceStatus
 * @input    : deviceId (str) — ID device cần theo dõi
 * @output   : { sensorData, cameraImage, deviceStatus, mqttStatus }
 * @lienquan : dashboard/src/services/mqtt.js, dashboard/src/store/alertStore.js
 * @alias    : mqtt, hook, realtime, sensor, subscribe
 */

import { useState, useEffect } from 'react'
import { connectMqtt, subscribeTopic, onStatusChange, getMqttStatus } from '../services/mqtt'
import { useAlertStore } from '../store/alertStore'
import { useAutomationStore } from '../store/automationStore'

const TOPIC_PREFIX = 'cuaLot'
const lastDeviceOnline = new Map()

export function useMqttStatus() {
  const [mqttStatus, setMqttStatus] = useState(getMqttStatus())

  useEffect(() => {
    connectMqtt()
    setMqttStatus(getMqttStatus())
    return onStatusChange(setMqttStatus)
  }, [])

  return mqttStatus
}

export function useMqttAlerts(deviceId = '+') {
  const addAlert = useAlertStore((s) => s.addAlert)

  useEffect(() => {
    connectMqtt()

    const cleanupWater = subscribeTopic(
      `${TOPIC_PREFIX}/${deviceId}/sensor/water`,
      (topic, msg) => {
        try {
          const data = JSON.parse(msg)

          if (data.temp_water !== undefined) {
            if (data.temp_water > 40) {
              addAlert({
                type: 'temp_high',
                device_id: _extractDeviceId(topic),
                message: `Nhiệt độ nước quá cao: ${data.temp_water}°C`,
              })
            } else if (data.temp_water < 15) {
              addAlert({
                type: 'temp_low',
                device_id: _extractDeviceId(topic),
                message: `Nhiệt độ nước quá thấp: ${data.temp_water}°C`,
              })
            }
          }
        } catch {}
      }
    )

    const cleanupWaterLevel = subscribeTopic(
      `${TOPIC_PREFIX}/${deviceId}/sensor/water_level`,
      (topic, msg) => {
        try {
          const data = JSON.parse(msg)

          if (data.water_level_percent !== undefined && data.water_level_percent <= 20) {
            addAlert({
              type: 'water_low',
              device_id: _extractDeviceId(topic),
              message: `Mực nước thấp: ${data.water_level_percent}%`,
            })
          }
        } catch {}
      }
    )

    const cleanupDeviceStatus = subscribeTopic(
      `${TOPIC_PREFIX}/${deviceId}/status`,
      (topic, msg) => {
        try {
          const data = JSON.parse(msg)
          const eventDeviceId = data.device_id || _extractDeviceId(topic)
          const status = String(data.status || '').toLowerCase()
          const isOnline = data.online === true || status === 'online'
          const isOffline = data.online === false || status === 'offline'
          if (!isOnline && !isOffline) return

          const prev = lastDeviceOnline.get(eventDeviceId)
          if (prev === isOnline) return
          lastDeviceOnline.set(eventDeviceId, isOnline)

          if (isOffline) {
            addAlert({
              type: 'device_offline',
              device_id: eventDeviceId,
              message: `Thiết bị mất kết nối MQTT/WiFi${data.reason ? ` (${data.reason})` : ''}.`,
            })
          } else if (prev === false) {
            addAlert({
              type: 'device_online',
              device_id: eventDeviceId,
              message: 'Thiết bị đã kết nối lại MQTT.',
            })
          }
        } catch {}
      }
    )

    const cleanupVisionAlerts = subscribeTopic(
      `${TOPIC_PREFIX}/alerts/${deviceId}/vision/+`,
      (topic, msg) => {
        try {
          const data = JSON.parse(msg)
          const eventDeviceId = data.device_id || _extractAlertDeviceId(topic)
          const alertType = data.type || _extractVisionAlertType(topic)
          if (alertType !== 'molting') return

          const confidence = Number(data.confidence)
          const confidenceText = Number.isFinite(confidence)
            ? `, độ tin cậy ${(confidence * 100).toFixed(0)}%`
            : ''

          addAlert({
            type: 'molting',
            device_id: eventDeviceId,
            message: data.body || `Phát hiện cua lột${confidenceText}.`,
            dedupe_key: data.event_id || `${eventDeviceId}:molting:${data.detected_at || Date.now()}`,
          })
        } catch {}
      }
    )

    return () => {
      cleanupWater()
      cleanupWaterLevel()
      cleanupDeviceStatus()
      cleanupVisionAlerts()
    }
  }, [deviceId, addAlert])
}

export function useMqttAutomationEvents(deviceId = '+') {
  const addAlert = useAlertStore((s) => s.addAlert)
  const updateAutomationStatus = useAutomationStore((s) => s.updateAutomationStatus)

  useEffect(() => {
    connectMqtt()

    const cleanupAutomation = subscribeTopic(
      `${TOPIC_PREFIX}/alerts/${deviceId}/automation/+`,
      (topic, msg) => {
        try {
          const data = JSON.parse(msg)
          const eventDeviceId = data.device_id || _extractAlertDeviceId(topic)
          if (!data.rule_name) data.rule_name = _extractAutomationRule(topic)
          updateAutomationStatus(eventDeviceId, data)

          const alert = _buildAutomationAlert(eventDeviceId, data)
          if (alert) addAlert(alert)
        } catch {}
      }
    )

    return () => {
      cleanupAutomation()
    }
  }, [deviceId, addAlert, updateAutomationStatus])
}

export function useMqtt(deviceId = '+') {
  const [sensorData,    setSensorData]    = useState(null)
  const [cameraImage,   setCameraImage]   = useState(null)
  const [deviceStatus,  setDeviceStatus]  = useState(null)
  const [mqttStatus,    setMqttStatus]    = useState(getMqttStatus())

  useEffect(() => {
    // Kết nối MQTT (singleton — chỉ connect 1 lần)
    connectMqtt()

    // Theo dõi trạng thái kết nối
    const cleanupStatus = onStatusChange(setMqttStatus)

    // Subscribe DHT11
    const cleanupDHT = subscribeTopic(
      `${TOPIC_PREFIX}/${deviceId}/sensor/dht11`,
      (topic, msg) => {
        try {
          const data = JSON.parse(msg)
          setSensorData((prev) => ({ ...prev, ...data, device_id: _extractDeviceId(topic) }))
        } catch {}
      }
    )

    // Subscribe Water temp
    const cleanupWater = subscribeTopic(
      `${TOPIC_PREFIX}/${deviceId}/sensor/water`,
      (topic, msg) => {
        try {
          const data = JSON.parse(msg)
          setSensorData((prev) => ({ ...prev, ...data, device_id: _extractDeviceId(topic) }))
        } catch {}
      }
    )

    // Subscribe Water level
    const cleanupWaterLevel = subscribeTopic(
      `${TOPIC_PREFIX}/${deviceId}/sensor/water_level`,
      (topic, msg) => {
        try {
          const data = JSON.parse(msg)
          setSensorData((prev) => ({ ...prev, ...data, device_id: _extractDeviceId(topic) }))
        } catch {}
      }
    )

    // Subscribe camera image (binary base64 hoặc URL)
    const cleanupCamera = subscribeTopic(
      `${TOPIC_PREFIX}/${deviceId}/camera/image`,
      (topic, msg) => {
        // MQTT.js nhận binary → convert sang blob URL
        setCameraImage({ ts: Date.now(), device_id: _extractDeviceId(topic) })
      }
    )

    // Subscribe device status
    const cleanupStatus2 = subscribeTopic(
      `${TOPIC_PREFIX}/${deviceId}/status`,
      (topic, msg) => {
        try {
          setDeviceStatus({ ...JSON.parse(msg), ts: Date.now() })
        } catch {}
      }
    )

    // Cleanup khi unmount
    return () => {
      cleanupStatus()
      cleanupDHT()
      cleanupWater()
      cleanupWaterLevel()
      cleanupCamera()
      cleanupStatus2()
    }
  }, [deviceId])

  return { sensorData, cameraImage, deviceStatus, mqttStatus }
}

function _extractDeviceId(topic) {
  const parts = topic.split('/')
  return parts[1] || 'unknown'
}

function _extractAlertDeviceId(topic) {
  const parts = topic.split('/')
  return parts[2] || 'unknown'
}

function _extractAutomationRule(topic) {
  const parts = topic.split('/')
  return parts[4] || 'unknown'
}

function _extractVisionAlertType(topic) {
  const parts = topic.split('/')
  return parts[4] || 'unknown'
}

function _formatAutomationValue(ruleName, value) {
  if (value === undefined || value === null) return ''
  const numberValue = Number(value)
  if (!Number.isFinite(numberValue)) return ''
  if (ruleName === 'water_fill') return ` (${numberValue.toFixed(0)}%)`
  return ` (${numberValue.toFixed(1)}°C)`
}

function _buildAutomationAlert(deviceId, data) {
  const ruleName = data.rule_name || data.rule
  const isOn = data.active === true || data.state === 'on'
  const valueText = _formatAutomationValue(ruleName, data.sensor_value)
  const relayText = data.channel ? `Relay ${data.channel}` : 'Relay'
  const dedupeKey = data.command_id || `${deviceId}:${ruleName}:${data.state}:${data.ts}`

  if (ruleName === 'water_fill') {
    return {
      type: isOn ? 'automation_water_fill_on' : 'automation_water_fill_off',
      device_id: deviceId,
      message: isOn
        ? `Bơm tự động đang chạy${valueText}. ${relayText}.`
        : `Bơm tự động đã tắt${valueText}. ${relayText}.`,
      dedupe_key: dedupeKey,
    }
  }

  if (ruleName === 'cooling_fan') {
    return {
      type: isOn ? 'automation_cooling_fan_on' : 'automation_cooling_fan_off',
      device_id: deviceId,
      message: isOn
        ? `Quạt tự động đang chạy${valueText}. ${relayText}.`
        : `Quạt tự động đã tắt${valueText}. ${relayText}.`,
      dedupe_key: dedupeKey,
    }
  }

  return null
}
