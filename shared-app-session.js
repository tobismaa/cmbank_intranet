import './hrms/js/firebase-config.js';
import {initializeApp,getApps} from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js';
import {getAuth,setPersistence,browserSessionPersistence,onAuthStateChanged,signInWithEmailAndPassword,signOut} from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js';
import {getFirestore,collection,query,where,getDocs} from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js';
export const sharedApp=getApps().find(app=>app.name==='[DEFAULT]')||initializeApp(window.HRHUB_FIREBASE_CONFIG);
export const sharedAuth=getAuth(sharedApp);
export const sharedSessionReady=(async()=>{
 await window.CMBTabSession.ready;
 await setPersistence(sharedAuth,browserSessionPersistence);
 window.CMBTabSession.registerSignOut(()=>signOut(sharedAuth));
 if(!window.CMBTabSession.hasLogin()||(sharedAuth.currentUser&&!window.CMBTabSession.hasLogin(sharedAuth.currentUser))){window.CMBTabSession.clear();await signOut(sharedAuth);}
 onAuthStateChanged(sharedAuth,user=>{if(!user&&!sharedAuth.currentUser)window.CMBTabSession.clear();});
})();
export const sharedDb=getFirestore(sharedApp);
export async function appSession(appName,email,password){
 if(['voucher','assets','fms'].includes(String(appName||'').toLowerCase()))throw new Error('You do not have access to this application.');
 await sharedSessionReady;
 await sharedAuth.authStateReady();
 if(email){const credential=await signInWithEmailAndPassword(sharedAuth,email,password);window.CMBTabSession.grant(credential.user);}
 const user=sharedAuth.currentUser;
 if(!user||!window.CMBTabSession.hasLogin(user))throw new Error('Sign in with your CMBank email and password.');
 const result=await getDocs(query(collection(sharedDb,'app_access'),where('email','==',user.email)));
 let docs=result.docs;
 if(docs.length>1){const own=docs.filter(d=>d.id===user.uid);const active=docs.filter(d=>d.data().apps?.includes(appName));docs=own.length===1?own:active.length===1?active:docs;}
 if(docs.length!==1)throw new Error(docs.length?'Contact Support to resolve duplicate access records.':'Contact Support to assign application access.');
 const access=docs[0].data();
 const maps={assets:{staff:'staff',manager:'staff',admin:'staff'},voucher:{requester:'initiator',initiator:'initiator',operations:'operations',fincon:'fincon',iad:'iad',coo:'coo',treasury:'treasury',all:'all'}};
 const role=maps[appName]?.[access.roles?.[appName]];
 if(access.status!=='active'||!access.apps?.includes(appName)||!role)throw new Error('You do not have access to this application. Contact Support.');
 return {user,role,name:user.displayName||user.email};
}
export async function hasSharedSession(){await sharedSessionReady;await sharedAuth.authStateReady();return Boolean(sharedAuth.currentUser)&&window.CMBTabSession.hasLogin(sharedAuth.currentUser);}
export async function signOutShared(){await sharedSessionReady;await signOut(sharedAuth);window.CMBTabSession.clear();}
