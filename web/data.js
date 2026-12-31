/* RLS-scoped persistence adapter for Wanger Couples. No service-role key belongs here. */
(function(root){
  "use strict";
  function unwrap(result){
    if(result && result.error) throw result.error;
    return result ? result.data : null;
  }
  function mapMoodRows(rows){
    const latest=new Map();
    (rows||[]).forEach(row=>{
      if(!latest.has(row.user_id)) latest.set(row.user_id,{
        id:row.user_id,emoji:row.emoji,label:row.label,act:row.activity||"",
        note:row.note||"",ts:Date.parse(row.created_at)
      });
    });
    return Array.from(latest.values());
  }
  function mapDiaryRows(rows){
    return (rows||[]).map(row=>({
      id:row.id,title:row.title,text:row.body,cat:row.category||"",
      mood:row.mood||"",visibility:row.visibility,uid:row.author_id,
      ts:Date.parse(row.created_at)
    }));
  }
  function mapEventRows(rows){
    return (rows||[]).map(row=>({
      id:row.id,title:row.title,date:row.event_date,icon:row.icon||"🎂",
      type:row.event_type||"custom",uid:row.created_by,ts:Date.parse(row.created_at)
    }));
  }
  async function load(client,userId){
    const profile=unwrap(await client.from("profiles")
      .select("id,display_name,nickname,birthday,tz,locale,photo_path")
      .eq("id",userId).maybeSingle());
    if(!profile) throw new Error("profile_missing");
    const [contextsR,lifecycleR]=await Promise.all([
      client.rpc("get_couple_context_v2"),
      client.rpc("get_my_couple_lifecycle")
    ]);
    const contexts=unwrap(contextsR);
    const context=Array.isArray(contexts)?contexts[0]:contexts;
    const state={
      coupleId:context&&context.couple_id||null,
      partnerId:context&&context.partner_id||null,
      profile:{
        id:"u"+userId,name:profile.display_name||"Partner",nick:profile.nickname||"",
        bday:profile.birthday||"",tz:profile.tz||"UTC",locale:profile.locale||"fa",
        photoPath:profile.photo_path||"",photo:""
      },
      partnerProfile:context&&context.partner_id?{
        id:"u"+context.partner_id,
        name:context.partner_display_name||"Partner",
        nick:context.partner_nickname||"",
        photoPath:context.partner_photo_path||"",photo:""
      }:null,
      relationshipStartDate:context&&context.relationship_start_date||"",
      status:[],cycle:null,events:[],diary:[],consents:[],consentHistory:[],
      partnerCycle:null,missYou:{my_count:0,partner_count:0,sent_today:false},lifecycle:unwrap(lifecycleR)||null,dailyQuestion:null,notificationPreferences:null
    };
    state.notificationPreferences=unwrap(await client.rpc("get_my_notification_preferences"))||null;
    if(!state.coupleId){
      if(state.profile.photoPath){
        try{
          const photo=unwrap(await client.storage.from("profile-photos").download(state.profile.photoPath));
          state.profile.photo=URL.createObjectURL(photo);
        }catch(_){state.profile.photo=""}
      }
      return state;
    }
    const [eventsR,diaryR,moodsR,cycleR,consentsR,partnerCycleR,historyR,missYouR,dailyQuestionR]=await Promise.all([
      client.from("events").select("id,title,event_date,icon,event_type,created_by,created_at")
        .eq("couple_id",state.coupleId).order("event_date",{ascending:true}),
      client.from("diary_entries").select("id,title,body,category,mood,visibility,author_id,created_at")
        .eq("couple_id",state.coupleId).order("created_at",{ascending:false}),
      client.from("mood_updates").select("id,user_id,emoji,label,activity,note,created_at")
        .eq("couple_id",state.coupleId).order("created_at",{ascending:false}).limit(40),
      client.from("cycle_records").select("period_start,cycle_length")
        .eq("user_id",userId).order("period_start",{ascending:false}).limit(1),
      client.from("sharing_consents").select("scope,granted")
        .eq("user_id",userId).eq("couple_id",state.coupleId),
      client.rpc("partner_cycle_view",{p_couple:state.coupleId}),
      client.from("sharing_consent_events")
        .select("scope,granted,occurred_at")
        .eq("user_id",userId).eq("couple_id",state.coupleId)
        .order("occurred_at",{ascending:false}).limit(50),
      client.rpc("get_miss_you_counts"),
      client.rpc("get_daily_question")
    ]);
    const events=unwrap(eventsR)||[];
    const diary=unwrap(diaryR)||[];
    const moods=unwrap(moodsR)||[];
    const cycles=unwrap(cycleR)||[];
    state.events=mapEventRows(events);
    state.diary=mapDiaryRows(diary);
    state.status=mapMoodRows(moods);
    state.consents=unwrap(consentsR)||[];
    state.consentHistory=unwrap(historyR)||[];
    const missRows=unwrap(missYouR)||[];
    state.missYou=Array.isArray(missRows)?(missRows[0]||state.missYou):missRows;
    state.dailyQuestion=unwrap(dailyQuestionR)||null;
    const photoPaths=[
      [state.profile,"photoPath"],
      [state.partnerProfile,"photoPath"]
    ];
    await Promise.all(photoPaths.map(async ([profile,key])=>{
      if(!profile||!profile[key])return;
      try{
        const photo=unwrap(await client.storage.from("profile-photos").download(profile[key]));
        profile.photo=URL.createObjectURL(photo);
      }catch(_){profile.photo=""}
    }));
    state.cycle=cycles[0]?{
      id:userId,start:cycles[0].period_start,len:cycles[0].cycle_length
    }:null;
    const partnerCycles=unwrap(partnerCycleR)||[];
    state.partnerCycle=partnerCycles[0]||null;
    return state;
  }
  async function save(client,userId,coupleId,kind,data){
    if(kind==="profile"){
      const profileUpdate={
        display_name:data.name||null,nickname:data.nick||null,birthday:data.bday||null
      };
      if(data.tz)profileUpdate.tz=data.tz;
      if(data.locale)profileUpdate.locale=data.locale;
      return unwrap(await client.from("profiles").update(profileUpdate).eq("id",userId));
    }
    if(kind==="settings"){
      return unwrap(await client.rpc("update_my_preferences",{
        p_timezone:data.tz,p_locale:data.locale,p_relationship_start_date:data.since||null
      }));
    }
    if(!coupleId) throw new Error("couple_required");
    if(kind==="status"){
      unwrap(await client.rpc("set_consent",{
        p_couple:coupleId,p_scope:"mood",p_granted:!!data.share
      }));
      return unwrap(await client.from("mood_updates").insert({
        couple_id:coupleId,user_id:userId,emoji:data.emoji,label:data.label,
        activity:data.act||null,note:data.note||null
      }));
    }
    if(kind==="diary"){
      return unwrap(await client.from("diary_entries").insert({
        couple_id:coupleId,author_id:userId,
        visibility:data.visibility==="shared"?"shared":"private",
        title:data.title,body:data.text,category:data.cat||null,mood:data.mood||null
      }));
    }
    if(kind==="event"){
      return unwrap(await client.from("events").insert({
        couple_id:coupleId,created_by:userId,title:data.title,
        event_date:data.date,icon:data.icon||null,event_type:data.type||"custom"
      }));
    }
    if(kind==="cycle"){
      const length=Number(data.len)||28;
      if(length<15||length>60) throw new Error("cycle_length_invalid");
      const start=String(data.start||"");
      const today=new Intl.DateTimeFormat("en-CA",{timeZone:data.tz||"UTC",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      if(!start||start>today) throw new Error("cycle_start_invalid");
      unwrap(await client.from("cycle_records").upsert({
        user_id:userId,period_start:data.start,cycle_length:length
      },{onConflict:"user_id,period_start"}));
      return unwrap(await client.rpc("set_consent",{
        p_couple:coupleId,p_scope:"cycle_phase",p_granted:!!data.share
      }));
    }
    if(kind==="relationship"){
      return unwrap(await client.rpc("set_relationship_start_date",{
        p_couple:coupleId,p_date:data.since||null
      }));
    }
    throw new Error("unsupported_operation");
  }

  async function sendMissYou(client){
    return unwrap(await client.rpc("send_miss_you"));
  }
  async function submitDailyAnswer(client,body){
    const text=String(body||"").trim();
    if(!text||text.length>2000)throw new Error("answer_invalid");
    return unwrap(await client.rpc("submit_daily_answer",{p_body:text}));
  }
  async function setQuestionPreferences(client,timezone,deliveryTime,enabled){
    if(!timezone||!/^([01]\d|2[0-3]):[0-5]\d$/.test(deliveryTime||""))throw new Error("question_preferences_invalid");
    return unwrap(await client.rpc("set_question_preferences",{
      p_timezone:timezone,p_delivery_time:deliveryTime+":00",p_enabled:!!enabled
    }));
  }
  async function setNotificationPreferences(client,timezone,quietStart,quietEnd,enabledKinds){
    if(!timezone||!/^([01]\d|2[0-3]):[0-5]\d$/.test(quietStart||"")||!/^([01]\d|2[0-3]):[0-5]\d$/.test(quietEnd||""))throw new Error("notification_preferences_invalid");
    return unwrap(await client.rpc("set_my_notification_preferences",{
      p_timezone:timezone,p_quiet_hours_start:quietStart+":00",
      p_quiet_hours_end:quietEnd+":00",p_enabled_kinds:enabledKinds||[]
    }));
  }
  async function setConsent(client,coupleId,scope,granted){
    if(!coupleId)throw new Error("couple_required");
    return unwrap(await client.rpc("set_consent",{
      p_couple:coupleId,p_scope:scope,p_granted:!!granted
    }));
  }
  async function sha256Hex(value){
    const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
  }
  function randomInviteToken(){
    const bytes=crypto.getRandomValues(new Uint8Array(32));
    return btoa(String.fromCharCode(...bytes)).split("+").join("-").split("/").join("_").replace(/=+$/g,"");
  }
  async function createInvitation(client){
    const token=randomInviteToken(),tokenHash=await sha256Hex(token);
    const result=unwrap(await client.rpc("create_my_invitation",{p_token_hash:tokenHash,p_ttl_seconds:172800}));
    const row=Array.isArray(result)?result[0]:result;
    if(!row?.invitation_id||!row?.expires_at)throw new Error("invitation_create_failed");
    return {token,invitationId:row.invitation_id,coupleId:row.couple_id,expiresAt:row.expires_at};
  }
  async function acceptInvitation(client,token){
    if(typeof token!=="string"||!/^[A-Za-z0-9_-]{40,50}$/.test(token))throw new Error("invitation_invalid");
    const tokenHash=await sha256Hex(token);
    return unwrap(await client.rpc("accept_couple_invitation",{p_token_hash:tokenHash}));
  }
  async function revokeInvitation(client,id){
    return unwrap(await client.rpc("revoke_my_invitation",{p_invitation:id}));
  }
  async function leaveCouple(client){
    return unwrap(await client.rpc("leave_my_couple"));
  }
  async function exportMyData(client){
    return unwrap(await client.rpc("export_my_data"));
  }
  async function uploadProfilePhoto(client,userId,file,oldPath){
    const allowed={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
    if(!file||!allowed[file.type])throw new Error("photo_type_invalid");
    if(file.size>5*1024*1024)throw new Error("photo_too_large");
    const path=userId+"/"+(crypto.randomUUID())+"."+allowed[file.type];
    const uploaded=unwrap(await client.storage.from("profile-photos").upload(path,file,{
      cacheControl:"3600",contentType:file.type,upsert:false
    }));
    try{
      unwrap(await client.from("profiles").update({photo_path:path}).eq("id",userId));
    }catch(error){
      await client.storage.from("profile-photos").remove([path]);
      throw error;
    }
    let cleanupWarning=false;
    if(oldPath&&oldPath.startsWith(userId+"/")&&oldPath!==path){
      const removed=await client.storage.from("profile-photos").remove([oldPath]);
      cleanupWarning=!!removed.error;
    }
    return {path,cleanupWarning,uploaded};
  }
  async function removeProfilePhoto(client,userId,oldPath){
    unwrap(await client.from("profiles").update({photo_path:null}).eq("id",userId));
    let cleanupWarning=false;
    if(oldPath&&oldPath.startsWith(userId+"/")){
      const removed=await client.storage.from("profile-photos").remove([oldPath]);
      cleanupWarning=!!removed.error;
    }
    return {cleanupWarning};
  }
  const api={load,save,setConsent,submitDailyAnswer,setQuestionPreferences,setNotificationPreferences,createInvitation,acceptInvitation,revokeInvitation,leaveCouple,exportMyData,
    uploadProfilePhoto,removeProfilePhoto,mapMoodRows,mapDiaryRows,mapEventRows,sendMissYou};
  root.WangerData=api;
  if(typeof module!=="undefined"&&module.exports) module.exports=api;
})(typeof window!=="undefined"?window:globalThis);
