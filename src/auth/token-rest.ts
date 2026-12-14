import {RequestError,type RequestApi} from '../training/http.js'
import {PUBLIC_API} from '../providers.js'
import {publicEvidence} from '../contracts/evidence.js'
export const tokenRoute=(path:string)=>/^\/v1\/projects\/[a-f0-9-]{36}\/tokens(?:\/[a-f0-9-]{36})?$/.test(path)
export async function tokenRest(token:string,path:string,init:Parameters<RequestApi>[1]={},fetcher:typeof fetch=fetch){
 const method=init.method??'GET',collection=/\/tokens$/.test(path)
 if(!tokenRoute(path)||!['GET','POST','DELETE'].includes(method)||method==='DELETE'&&collection||method!=='DELETE'&&!collection||init.form)throw new RequestError('TOKEN_ROUTE_REFUSED','rejected')
 if((init.method==='POST')&&!init.key)throw new RequestError('INVALID_IDEMPOTENCY_KEY','rejected')
 const endpoint=PUBLIC_API.baseUrl+path
 let response:Response
 try{response=await fetcher(endpoint,{method:init.method??'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',...(init.key?{'Idempotency-Key':init.key}:{})},body:init.body===undefined?undefined:JSON.stringify(init.body),signal:init.signal,redirect:'error'})}
 catch{throw new RequestError(init.method&&init.method!=='GET'?'WRITE_OUTCOME_UNKNOWN':'REST_READ_UNAVAILABLE',init.method&&init.method!=='GET'?'unknown':'rejected')}
 if(response.status===204)return {acknowledged:true,...(response.headers.get('x-request-id')?{requestTrace:{requestId:response.headers.get('x-request-id')}}:{})}
 if(Number(response.headers.get('content-length')??0)>1048576)throw new RequestError('REST_RESPONSE_TOO_LARGE','unknown')
 const text=await response.text();if(Buffer.byteLength(text)>1048576)throw new RequestError('REST_RESPONSE_TOO_LARGE','unknown')
 let value:any;try{value=JSON.parse(text)}catch{throw new RequestError('REST_RESULT_INVALID',response.ok?'unknown':'rejected',response.status)}
 if(!response.ok)throw new RequestError(typeof value.code==='string'&&/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(value.code)?value.code:'REST_BUSINESS_ERROR',response.status>=500?'unknown':'rejected',response.status,publicEvidence({...value,requestId:response.headers.get('x-request-id')}))
 return value
}
