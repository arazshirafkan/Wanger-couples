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
      uid:row.created_by,ts:Date.parse(row.created_at)
    }));
  }
  async function load(client,userId){
    const profile=unwrap(await client.from("profiles")
      .select("id,display_name,nickname,birthday,tz,locale")
      .eq("id",userId).maybeSingle());
    if(!profile) throw new Error("profile_missing");
    const contexts=unwrap(await client.rpc("get_couple_context"));
    const context=Array.isArray(contexts)?contexts[0]:contexts;
    const state={
      coupleId:context&&context.couple_id||null,
      partnerId:context&&context.partner_id||null,
      profile:{
        id:"u"+userId,name:profile.display_name||"Partner",nick:profile.nickname||"",
        bday:profile.birthday||"",tz:profile.tz||"UTC",locale:profile.locale||"fa"
      },
      partnerProfile:context&&context.partner_id?{
        id:"u"+context.partner_id,
        name:context.partner_display_name||"Partner",
        nick:context.partner_nickname||""
      }:null,
      relationshipStartDate:context&&context.relationship_start_date||"",
      status:[],cycle:null,events:[],diary:[],consents:[],partnerCycle:null
    };
    if(!state.coupleId) return state;
    const [eventsR,diaryR,moodsR,cycleR,consentsR,partnerCycleR]=await Promise.all([
      client.from("events").select("id,title,event_date,icon,created_by,created_at")
        .eq("couple_id",state.coupleId).order("event_date",{ascending:true}),
      client.from("diary_entries").select("id,title,body,category,mood,visibility,author_id,created_at")
        .eq("couple_id",state.coupleId).order("created_at",{ascending:false}),
      client.from("mood_updates").select("id,user_id,emoji,label,activity,note,created_at")
        .eq("couple_id",state.coupleId).order("created_at",{ascending:false}).limit(40),
      client.from("cycle_records").select("period_start,cycle_length")
        .eq("user_id",userId).order("period_start",{ascending:false}).limit(1),
      client.from("sharing_consents").select("scope,granted")
        .eq("user_id",userId).eq("couple_id",state.coupleId),
      client.rpc("partner_cycle_view",{p_couple:state.coupleId})
    ]);
    const events=unwrap(eventsR)||[];
    const diary=unwrap(diaryR)||[];
    const moods=unwrap(moodsR)||[];
    const cycles=unwrap(cycleR)||[];
    state.events=mapEventRows(events);
    state.diary=mapDiaryRows(diary);
    state.status=mapMoodRows(moods);
    state.consents=unwrap(consentsR)||[];
    state.cycle=cycles[0]?{
      id:userId,start:cycles[0].period_start,len:cycles[0].cycle_length
    }:null;
    const partnerCycles=unwrap(partnerCycleR)||[];
    state.partnerCycle=partnerCycles[0]||null;
    return state;
  }
  async function save(client,userId,coupleId,kind,data){
    if(kind==="profile"){
      return unwrap(await client.from("profiles").update({
        display_name:data.name||null,nickname:data.nick||null,birthday:data.bday||null
      }).eq("id",userId));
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
        event_date:data.date,icon:data.icon||null
      }));
    }
    if(kind==="cycle"){
      const length=Number(data.len)||28;
      if(length<15||length>60) throw new Error("cycle_length_invalid");
      const start=String(data.start||"");
      if(!start||start>new Date().toISOString().slice(0,10)) throw new Error("cycle_start_invalid");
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
  const api={load,save,mapMoodRows,mapDiaryRows,mapEventRows};
  root.WangerData=api;
  if(typeof module!=="undefined"&&module.exports) module.exports=api;
})(typeof window!=="undefined"?window:globalThis);
