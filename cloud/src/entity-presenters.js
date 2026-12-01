export const toPublicUser = (userRow) => ({
  id: userRow.id,
  email: userRow.email,
  role: userRow.role,
  status: userRow.status,
  createdAt: userRow.created_at
})

export const toPublicDevice = (deviceRow) => ({
  deviceId: deviceRow.device_id,
  deviceName: deviceRow.device_name,
  os: deviceRow.os,
  lastSeenAt: deviceRow.last_seen_at,
  revoked: Number(deviceRow.revoked) === 1
})
