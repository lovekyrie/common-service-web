import type { ApiResponse, ListResponseData } from './index'
import axios from 'axios'
import request from '@/utils/request'

export enum Status {
  Pending,
  Signing,
  Completed,
  Expired,
}

export interface Signature {
  id: string
  completedAt: string
}

export interface Task {
  id: string
  status: Status
  expiresAt: string
  qrCode: string
}

const baseURL = '/api/signatures'
export const signatureApi = {
  create: () => request.post<ApiResponse<Task>>(baseURL),
  status: (id: string) => request.get<ApiResponse<Omit<Task, 'qrCode'>>>(`${baseURL}/${id}/status`),
  latest: () => request.get<ApiResponse<Signature | null>>(`${baseURL}/latest`),
  history: (page: number) => request.get<ApiResponse<ListResponseData<Signature>>>(baseURL, { page }),
  image: (id: string) => request.get<Blob>(`${baseURL}/${id}/image`, undefined, { responseType: 'blob' }),
}

// 微信端仅凭签名链接和本次扫码会话访问，不触发后台登录跳转。
const mobile = axios.create({ baseURL, timeout: 15000 })
type ScanResult = ApiResponse<{ status: Status, expiresAt?: string }>

export function startSigning(ticket: string, signer: string) {
  return mobile.post<ScanResult>('start', { ticket, signer })
}

export function completeSigning(ticket: string, signer: string, image: Blob) {
  const body = new FormData()
  body.append('ticket', ticket)
  body.append('signer', signer)
  body.append('image', image, 'signature.png')
  return mobile.post<ScanResult>('complete', body)
}
