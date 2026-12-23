import {appSession,signOutShared} from '../../shared-app-session.js?v=20261016-idle-logout';
export async function loginUser(email,password){await appSession('voucher',email,password);location.href='dashboard.html';}
export async function logout(){await signOutShared();sessionStorage.removeItem('userId');sessionStorage.removeItem('userRole');sessionStorage.removeItem('userName');location.href='../index.html?login=1';}
export async function requireAuth(){try{const session=await appSession('voucher');return {id:session.user.uid,role:session.role,name:session.name};}catch(error){location.replace('index.html');throw error;}}
