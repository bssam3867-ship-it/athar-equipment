// تطبيق المعدات المنفصل — نسخة أونلاين (Cloudflare Pages + Supabase).
(function(){
'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const addDays=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x;};
const satOf=d=>addDays(d,-((d.getDay()+1)%7));
const today=new Date(), sat=satOf(today), wd=n=>iso(addDays(sat,Math.min(n,6)));
let seq=2000; const nid=p=>p+'-'+(++seq);
const PRESETS={'بوكلين':750,'رافعة JCB':650,'شيول':640,'رصاصة صغيرة':360,'بوبكات':360,'كمبروسر مياه':600,'سطحة ونش':650,'قلاب سكس':600,'جريدر':900,'كرين 25 طن':450};
const SECTIONS=['owners','projects','logs','report','statement','drivers','approvals','late_logs'];
let DB={users:[],sites:[],owners:[],equipment:[],logs:[],vehicles:[],drivers:[],driverLogs:[],violations:[],weeklyEntries:[],weeklyReports:[],audit:[]};
let companyLogo='',companyLogoDims=null,gravelTripPriceDefault=120,soilTripPriceDefault=90,snapshotTripPrices='120|90';
function applyLogo(){
 const has=!!companyLogo;
 const set=(id,show,src)=>{const e=$(id);if(!e)return;e.classList.toggle('hidden',!show);if(src)e.src=companyLogo;};
 set('headerLogo',has,true);set('loginLogoImg',has,true);set('loginLogoFallback',!has,false);
 set('logoPreview',has,true);set('logoEmpty',!has,false);set('removeLogoBtn',has,false);
}

// ===== Online layer (Supabase) =====
const cfg=window.APP_CONFIG||{};
const sb=(window.supabase&&cfg.SUPABASE_URL&&!cfg.SUPABASE_URL.includes('YOUR-'))?window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY):null;
let snapshot=null, snapshotLogo='', saveTimer=null, saving=false, savePromise=null;
const COLLECTIONS=[['sites','sites'],['owners','owners'],['equipment','equipment'],['logs','logs'],['vehicles','vehicles'],['drivers','drivers'],['driverLogs','driver_logs'],['violations','violations'],['weeklyReports','weekly_reports']];
function clone(x){return JSON.parse(JSON.stringify(x));}
async function loadState(){
 const {data,error}=await sb.rpc('get_state');
 if(error)throw error;
 DB={users:data.users||[],sites:data.sites||[],owners:data.owners||[],equipment:data.equipment||[],logs:data.logs||[],vehicles:data.vehicles||[],drivers:data.drivers||[],driverLogs:data.driver_logs||[],violations:data.violations||[],weeklyEntries:data.weekly_entries||[],weeklyReports:data.weekly_reports||[],audit:data.audit||[]};
 companyLogo=data.logo||'';companyLogoDims=data.logo_dims||null;gravelTripPriceDefault=Number(data.gravel_trip_price??120);soilTripPriceDefault=Number(data.soil_trip_price??90);snapshotTripPrices=gravelTripPriceDefault+'|'+soilTripPriceDefault;
 snapshot=clone(DB);snapshotLogo=companyLogo;
 return data.me;
}
function diffChanges(){
 const changes={};
 for(const [key,table] of COLLECTIONS){
  const before=new Map((snapshot?.[key]||[]).map(x=>[x.id,JSON.stringify(x)]));
  const after=new Map((DB[key]||[]).map(x=>[x.id,x]));
  const upserts=[...after.values()].filter(x=>before.get(x.id)!==JSON.stringify(x));
  const deletes=[...before.keys()].filter(id=>!after.has(id));
  if(upserts.length||deletes.length)changes[table]={upserts,deletes};
 }
 // permissions only for users
 const perm=[];
 for(const u of DB.users){const b=(snapshot?.users||[]).find(x=>x.id===u.id);if(b&&JSON.stringify(b.permissions||[])!==JSON.stringify(u.permissions||[]))perm.push({id:u.id,permissions:u.permissions||[]});}
 if(perm.length&&canManagePermissions())changes.permissions=perm;
 const titles=[];
 for(const u of DB.users){const b=(snapshot?.users||[]).find(x=>x.id===u.id);if(b&&String(b.job_title||'')!==String(u.job_title||''))titles.push({id:u.id,job_title:u.job_title||''});}
 if(titles.length)changes.job_titles=titles;
 const assigns=[];
 for(const u of DB.users){const b=(snapshot?.users||[]).find(x=>x.id===u.id);if(b&&JSON.stringify(b.site_ids||[])!==JSON.stringify(u.site_ids||[]))assigns.push({id:u.id,site_ids:u.site_ids||[]});}
 if(assigns.length&&isOwner())changes.site_assignments=assigns;
 return changes;
}
async function persist(){
 if(!sb||!me)return true;
 if(saving){await savePromise;return persist();}
 const changes=diffChanges();const logoChanged=companyLogo!==snapshotLogo;if(gravelTripPriceDefault+'|'+soilTripPriceDefault!==snapshotTripPrices)changes.trip_prices={gravel:gravelTripPriceDefault,soil:soilTripPriceDefault};
 if(!Object.keys(changes).length&&!logoChanged)return true;
 saving=true;
 savePromise=(async()=>{
  try{
   if(Object.keys(changes).length){const {error}=await sb.rpc('apply_changes',{p_changes:changes});if(error)throw error;}
   if(logoChanged){const {error}=await sb.rpc('set_logo',{p_logo:companyLogo||null,p_dims:companyLogoDims});if(error)throw error;}
   const keepTab=currentTab;const myId=me.id;await loadState();me=DB.users.find(u=>u.id===myId)||me;currentTab=keepTab;renderAll();
   return true;
  }catch(e){
   console.error(e);alert('ما اتحفظش التعديل أونلاين: '+(e.message||e)+'\nهيتم تحديث البيانات من الخادم.');
   try{const myId=me.id;await loadState();me=DB.users.find(u=>u.id===myId)||me;renderAll();}catch(_){ }
   return false;
  }finally{saving=false;}
 })();
 return savePromise;
}
function save(){
 if(!sb||!me)return Promise.resolve(true);
 clearTimeout(saveTimer);
 return new Promise(resolve=>{saveTimer=setTimeout(()=>{saveTimer=null;persist().then(resolve,()=>resolve(false));},350);});
}
// حفظ فوري من غير انتظار: للحذف حتى لا يضيع لو اتحدثت البيانات قبل الحفظ المؤجل
function saveNow(){clearTimeout(saveTimer);saveTimer=null;return persist();}
// تأكيد داخل التطبيق بدل confirm الأصلي (لا يظهر في بعض المتصفحات/التطبيقات المدمجة فيبدو الزر لا يعمل)
function confirmInApp(message){
 return new Promise(resolve=>{
  const overlay=document.createElement('div');
  overlay.setAttribute('role','alertdialog');overlay.setAttribute('aria-modal','true');
  overlay.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  overlay.innerHTML=`<div style="background:#fff;color:#111;border-radius:16px;padding:20px;max-width:360px;width:100%;text-align:center;box-shadow:0 12px 40px rgba(0,0,0,.25)"><p style="margin:0 0 16px;font-size:17px;font-weight:700">${esc(message)}</p><div style="display:flex;gap:10px;justify-content:center"><button type="button" class="danger" data-confirm-yes style="min-width:120px">تأكيد الحذف</button><button type="button" class="secondary" data-confirm-no style="min-width:100px">إلغاء</button></div></div>`;
  const done=v=>{overlay.remove();resolve(v);};
  overlay.querySelector('[data-confirm-yes]').onclick=()=>done(true);
  overlay.querySelector('[data-confirm-no]').onclick=()=>done(false);
  overlay.onclick=e=>{if(e.target===overlay)done(false);};
  document.body.appendChild(overlay);
  overlay.querySelector('[data-confirm-no]').focus();
 });
}

let accountRequests=[], pendingCreateRequestId=null, pendingResetRequestId=null, editingLogId=null, editingOwnerId=null, editingEqId=null, editingProjectId=null, logPhotoData='';
let me=null, weekStart=satOf(new Date()), contractorWeekStart=satOf(new Date()), reportType='week', reportAnchor=new Date(), customFrom=iso(satOf(new Date())), customTo=iso(addDays(satOf(new Date()),6)), lang=localStorage.getItem('eq_lang')||'ar';
let stmtType='week', stmtAnchor=new Date(), stmtCustomFrom=iso(satOf(new Date())), stmtCustomTo=iso(addDays(satOf(new Date()),6)), stmtOwnerId='', reportProjectId='', stmtProjectId='';
const I={
ar:{company:'شركة أثر التميز للمقاولات',logout:'خروج',loginSub:'نظام المعدات — ادخل برقم الهوية وكلمة المرور (حروف وأرقام)',demoNote:'نسخة تجريبية منفصلة للمعدات فقط ببيانات وهمية واضحة، تعمل من غير إنترنت. التسجيلات للتجربة ولا تتحفظ على نظام الشركة.',demoLoginLabel:'الدخول التجريبي (صاحب الشركة):',quickLogin:'دخول تجريبي سريع',nationalId:'رقم الهوية / الإقامة',pin:'كلمة المرور',login:'تسجيل الدخول',loginHint:'ادخل برقم الهوية وكلمة المرور الخاصة بحسابك.',home:'الرئيسية',equipmentCount:'المعدات',pendingLogs:'يوميات بانتظار الاعتماد',idleWeek:'ساعات خمول الأسبوع',weekTotal:'إجمالي الأسبوع المعتمد',addLog:'تسجيل يومية معدة',weeklyReport:'التقرير النهائي',reportPeriod:'فترة التقرير (الافتراضي أسبوعي)',periodDay:'اليوم',periodWeek:'الأسبوع',periodMonth:'الشهر',periodCustom:'فترة مخصصة',fromDate:'من تاريخ',toDate:'إلى تاريخ',currentPeriod:'الفترة الحالية',ownerPeriodTotal:'إجمالي صاحب المعدة في الفترة المختارة (المعتمد)',exceptions:'استثناءات تحتاج مراجعة',owners:'أصحاب المعدات',addOwner:'إضافة صاحب معدة',addEquipment:'إضافة معدة',ownersEquipment:'أصحاب المعدات ومعداتهم',searchEq:'ابحث عن معدة أو صاحب…',ownerName:'اسم الصاحب',accountType:'نوع الحساب',mainAccount:'رئيسي',separateAccount:'منفصل',add:'إضافة',owner:'الصاحب',equipmentName:'اسم المعدة',dailyRate:'سعر اليوم (ر.س)',logs:'يوميات المعدات',logHint:'اختر الموقع والمعدة والساعات ثم احفظ. اليوم = 8 ساعات.',equipment:'المعدة',site:'موقع العمل',date:'التاريخ',workHours:'ساعات التشغيل',idleHours:'ساعات الخمول',meterStart:'عداد البداية',meterEnd:'عداد النهاية',status:'الحالة',stWork:'عمل',stIdle:'خمول',stBreakdown:'عطل',stMaintenance:'صيانة',stRain:'مطر / توقف',notes:'ملاحظات',saveLog:'حفظ اليومية',thisWeek:'هذا الأسبوع',reportHint:'الطباعة وPDF وExcel للتقرير النهائي فقط: كل صاحب حسابه لوحده، الرئيسي والمنفصل، والإجمالي العام في الآخر. المعتمد فقط يدخل التقرير.',print:'طباعة',copySummary:'نسخ الملخص',approvals:'اعتماد اليوميات',audit:'سجل التدقيق',myAccount:'حسابي',permissions:'صلاحيات يمنحها مدير النظام أو صاحب الشركة',permHint:'كل الأقسام مخفية افتراضيًا عن باقي الحسابات، ويظهر لكل حساب فقط القسم اللي ليه صلاحية. الاستثناء: الرئيسية وحسابي للجميع، وكشف الحساب للمحاسب افتراضيًا، ويوميات وكشف حساب صاحب المعدة لمعداته وحسابه هو فقط. مدير النظام أو صاحب الشركة فقط يمنحان أو يسحبان أي صلاحية.',account:'الحساب',savePermissions:'حفظ الصلاحيات',backup:'نسخة احتياطية وتصدير',resetDemo:'تصفير التجربة',sar:'ر.س',hours:'ساعة',days:'يوم',amount:'المبلغ',rate:'سعر اليوم',total:'الإجمالي',grand:'الإجمالي العام',mainSection:'القسم الرئيسي',separateSection:'حسابات منفصلة',ownerTotal:'إجمالي صاحب المعدة',ownerWeekTotal:'إجمالي صاحب المعدة هذا الأسبوع (المعتمد)',sectionTotal:'إجمالي القسم',prepared:'إعداد',approvedBy:'اعتماد',week:'الأسبوع',approved:'معتمدة',pending:'بانتظار الاعتماد',rejected:'مرفوضة',approve:'اعتماد',reject:'رفض',delete:'حذف',noData:'لا توجد بيانات',saved:'تم الحفظ',fillRequired:'املأ الحقول المطلوبة',badLogin:'بيانات الدخول غير صحيحة',roleOwner:'صاحب الشركة',roleSupervisor:'مراقب/مشرف موقع',roleAccountant:'محاسب',roleHr:'موارد بشرية',roleContractor:'مقاول / صاحب معدات',myEquipment:'معداتي وحسابي فقط',allEquipment:'كل المعدات والحسابات',permOwners:'الموردون / أصحاب المعدات والمعدات الموحدة',permProjects:'المشاريع والمواقع',projects:'المشاريع',permLogs:'اليوميات',permReport:'التقرير',permApprovals:'الاعتمادات والتدقيق',permLate_logs:'يوميات منسية أكثر من 48 ساعة',halfDay:'نص يوم',fullDay:'يوم كامل',meter:'العداد',by:'بواسطة',registeredBy:'سجلها',copied:'تم نسخ الملخص',confirmDelete:'حذف هذا التسجيل؟',confirmReset:'تصفير بيانات التجربة؟',siteOnly:'مراقب الموقع يسجل في مشاريعه المربوطة فقط ولا يرى الأسعار أو التقارير أو كشوف الحساب.',repeatCount:'عدد مرات التسجيل',contractorHint:'حسابك خاص بك: ترى وتسجل معداتك ويومياتها وحسابك فقط، ولا ترى أي مقاول آخر. اليومية اللي تدخلها بنفسك لازم اعتماد المراقب والمشرف معًا.',myWeekLogs:'يوميات معداتي هذا الأسبوع',myWeekLogsHint:'يوميات معداتك أنت فقط في حسابك الخاص، ولا تظهر يوميات أي مقاول آخر.',myWeekTotal:'إجمالي يومياتي المعتمدة هذا الأسبوع',noWeekLogs:'لا توجد يوميات لمعداتك في هذا الأسبوع',lateLog:'يومية منسية',lateReason:'سبب التأخير',lateLogHint:'يومية منسية بتاريخ سابق: اكتب سبب التأخير. يوميات صاحب الشركة ومدير النظام ومهندس الموقع والمراقب معتمدة مباشرة، ويومية صاحب المعدة بانتظار اعتماد المراقب والمشرف.',lateReasonRequired:'اكتب سبب تأخير اليومية المنسية',futureDate:'لا يمكن تسجيل يومية بتاريخ مستقبلي',savedPendingApproval:'تم الحفظ بانتظار الاعتماد من صاحب الشركة أو مشرف/مراقب له صلاحية الاعتمادات، ولن تدخل التقرير قبل اعتمادها',awaitingOwnerApproval:'بانتظار موافقة صاحب الشركة أو مشرف/مراقب له صلاحية الاعتمادات (غير المسجّل)',ownerApprovalOnly:'اعتماد اليومية المنسية من صاحب الشركة أو مشرف/مراقب له صلاحية الاعتمادات، ولا يعتمد المسجّل يوميته بنفسه',drivers:'سواقين الشركة',permDrivers:'سواقين ومعدات الشركة',driversTitle:'سواقين ومعدات الشركة',driversHint:'كل سواق مرتبط بسيارته أو معدته، وشغله يتسجل بعدد الردود أو الساعات من مراقب الموقع، والمخالفة بخطأ السواق تتخصم من راتبه.',driver:'السواق',addDriver:'إضافة سواق',driverName:'اسم السواق',salary:'الراتب الأساسي',vehicle:'السيارة / المعدة',addVehicle:'إضافة سيارة / معدة شركة',vehicleName:'اسم السيارة / المعدة',plate:'رقم اللوحة / الكود',vehicleType:'النوع',typeVehicle:'سيارة',typeEquipment:'معدة',logDriverWork:'تسجيل شغل سواق',drvLogHint:'التسجيل من مراقب الموقع في موقعه فقط، بعدد الردود أو الساعات حسب نوع الشغل. التسجيل الجديد بانتظار الاعتماد ولا يدخل التقرير قبل اعتماده.',trips:'عدد الردود',saveDriverWork:'حفظ الشغل',driverLogs:'شغل السواقين',violations:'مخالفات السواقين',violationsHint:'المخالفة بخطأ السواق تتخصم من راتبه وتظهر في التقرير، واللي مش بخطأه تتحملها الشركة ولا تتخصم منه.',addViolation:'تسجيل مخالفة',violationType:'نوع المخالفة',violationAmount:'قيمة المخالفة (ر.س)',driverFaultLabel:'المسؤولية',driverFault:'بخطأ السواق — تتخصم عليه',notDriverFault:'مش بخطأه — تتحملها الشركة',deducted:'مخالفات مخصومة',companyBears:'تتحملها الشركة',netSalary:'الصافي بعد الخصم',driversReport:'تقرير سواقين الشركة النهائي',driversReportHint:'الطباعة وPDF وExcel للتقرير النهائي فقط على ورقة A4: ردود وساعات كل سواق، والمخالفات المخصومة، والراتب والصافي. الشغل المعتمد فقط يدخل التقرير.',totalTrips:'إجمالي الردود',totalHours:'إجمالي الساعات',remainingCarried:'متبقي يُرحَّل للشهر التالي',vSpeed:'سرعة',vSignal:'قطع إشارة',vParking:'وقوف خاطئ',vBelt:'حزام',vPhone:'جوال',vOverload:'حمولة زائدة',vOther:'أخرى',tripsOrHours:'سجل عدد الردود أو الساعات',companyLogo:'شعار الشركة',logoHint:'ارفع شعار الشركة مرة واحدة، وسيظهر في البرنامج ويُطبع في التقرير النهائي A4 وPDF وExcel. صاحب الشركة فقط يرفعه أو يزيله.',uploadLogo:'رفع / تغيير الشعار',removeLogo:'إزالة الشعار',logoSaved:'تم حفظ الشعار',logoRemoved:'تمت إزالة الشعار',logoBad:'اختر صورة صالحة للشعار',createAccount:'إنشاء حساب جديد',forgotPin:'نسيت كلمة المرور / إعادة تعيين كلمة المرور',createAccountHint:'طلبك يروح لصاحب الشركة/مدير النظام للموافقة، والحساب ما يشتغلش قبل الموافقة. كلمة المرور المؤقتة يسلَّم لك بعد الاعتماد.',resetHint:'طلبك يروح لصاحب الشركة/مدير النظام، وهو يعيد تعيين كلمة مرورك ويسلّمه لك مباشرة. كلمة المرور ما تتغيرش من هنا.',fullName:'الاسم بالكامل',requestedRole:'نوع الحساب',phoneOptional:'رقم الجوال (اختياري)',sendRequest:'إرسال الطلب',requestSent:'تم إرسال الطلب. هيوصلك الرد من صاحب الشركة/مدير النظام بعد المراجعة.',requestFailed:'ما اتبعتش الطلب، راجع البيانات وحاول تاني.',accountRequests:'طلبات الحسابات وإعادة التعيين',accountRequestsHint:'طلبات إنشاء الحساب وإعادة تعيين كلمة المرور المعلّقة. الاعتماد يجهّز بيانات الحساب تحت، وانت تختار الموقع/صاحب المعدات وكلمة المرور المؤقتة.',createRequest:'طلب إنشاء حساب',resetRequest:'طلب إعادة تعيين كلمة مرور',noRequests:'لا توجد طلبات معلّقة',prepareApprove:'اعتماد وتجهيز الحساب',prepareReset:'تجهيز إعادة التعيين',markDone:'تمت المعالجة',statement:'كشف حساب',permStatement:'كشف حساب أصحاب المعدات',statementHint:'كشف حساب صاحب معدة واحد: اليوميات المعتمدة فقط في الفترة المختارة، بالسعر والمبلغ وإجمالي الفترة. يقدر يعمله المحاسب أو صاحب الشركة/مدير النظام، وصاحب المعدة/المقاول يرى كشف حسابه هو فقط، ولا تظهر الأسعار لغير المخول.',statementOwner:'صاحب المعدة',statementPeriod:'فترة كشف الحساب (الافتراضي أسبوعي)',statementTotal:'إجمالي كشف الحساب في الفترة',noStatement:'لا توجد يوميات معتمدة في هذه الفترة',dualApproval:'اعتماد مزدوج: المراقب + المشرف',monitorApproval:'اعتماد المراقب',supervisorApproval:'اعتماد المشرف',approvedByName:'اعتمدها',remainingApproval:'باقي',savedDualApproval:'تم الحفظ بانتظار اعتماد المراقب والمشرف معًا، ولن تدخل كشف الحساب أو التقرير قبل الاعتمادين',savedApprovedOwner:'تم حفظ اليومية معتمدة مباشرة من غير اعتماد',awaitingDualApproval:'بانتظار اعتماد المراقب والمشرف معًا (غير صاحب اليومية)',dualApprovalOnly:'يومية صاحب المعدة يعتمدها المراقب والمشرف معًا فقط، ولا يعتمد صاحب اليومية يوميته بنفسه',ownEquipmentOnly:'صاحب المعدة يسجل معداته هو فقط',edit:'تعديل',editLog:'تعديل اليومية',saveEdit:'حفظ التعديل',cancelEdit:'إلغاء التعديل',logEdited:'تم تعديل اليومية وتسجيل التعديل في سجل التدقيق',logEditedDual:'تم تعديل اليومية وتسجيله في سجل التدقيق، ورجعت بانتظار اعتماد المراقب والمشرف معًا',editRequestSent:'اترسل طلب التعديل لمدير النظام، واليومية ما اتغيرتش لحد الموافقة',editRequests:'طلبات تعديل اليوميات',editRequestBy:'طلب التعديل',beforeEdit:'قبل',afterEdit:'بعد',awaitingEditApproval:'طلب تعديل بانتظار موافقة مدير النظام',approveEdit:'موافقة على التعديل',rejectEdit:'رفض التعديل',editApprovedMsg:'تمت الموافقة على التعديل وتطبيقه وتسجيله في سجل التدقيق',editRejectedMsg:'تم رفض طلب التعديل وتسجيله في سجل التدقيق'},
en:{company:'Athar Al Tamayoz Contracting',logout:'Logout',loginSub:'Equipment system — sign in with national ID and password (letters and numbers)',demoNote:'Separate equipment-only trial with clearly dummy data, works offline. Entries are for trial and are not saved to the company system.',demoLoginLabel:'Demo login (company owner):',quickLogin:'Quick demo login',nationalId:'National ID / Iqama',pin:'Password',login:'Sign in',loginHint:'Sign in with your national ID and password.',home:'Home',equipmentCount:'Equipment',pendingLogs:'Logs awaiting approval',idleWeek:'Idle hours this week',weekTotal:'Approved week total',addLog:'Log equipment day',weeklyReport:'Final report',reportPeriod:'Report period (weekly by default)',periodDay:'Day',periodWeek:'Week',periodMonth:'Month',periodCustom:'Custom period',fromDate:'From date',toDate:'To date',currentPeriod:'Current period',ownerPeriodTotal:'Equipment owner total for selected period (approved)',exceptions:'Exceptions needing review',owners:'Equipment owners',addOwner:'Add equipment owner',addEquipment:'Add equipment',ownersEquipment:'Owners and their equipment',searchEq:'Search equipment or owner…',ownerName:'Owner name',accountType:'Account type',mainAccount:'Main',separateAccount:'Separate',add:'Add',owner:'Owner',equipmentName:'Equipment name',dailyRate:'Daily rate (SAR)',logs:'Equipment daily logs',logHint:'Pick the site, equipment and hours, then save. One day = 8 hours.',equipment:'Equipment',site:'Work site',date:'Date',workHours:'Working hours',idleHours:'Idle hours',meterStart:'Meter start',meterEnd:'Meter end',status:'Status',stWork:'Work',stIdle:'Idle',stBreakdown:'Breakdown',stMaintenance:'Maintenance',stRain:'Rain / stoppage',notes:'Notes',saveLog:'Save daily log',thisWeek:'This week',reportHint:'Print, PDF and Excel are for the final report only: each owner separate, main and separate accounts, grand total last. Approved logs only.',print:'Print',copySummary:'Copy summary',approvals:'Log approvals',audit:'Audit log',myAccount:'My account',permissions:'Permissions granted by system administrator or company owner',permHint:'All sections are hidden by default; each account sees only sections it is granted. Exceptions: Home and My account for everyone, statement by default for the accountant, and daily logs/statement for an equipment owner for his own equipment/account only. Only the system administrator or company owner grants or revokes permissions.',account:'Account',savePermissions:'Save permissions',backup:'Backup and export',resetDemo:'Reset trial',sar:'SAR',hours:'hours',days:'days',amount:'Amount',rate:'Daily rate',total:'Total',grand:'Grand total',mainSection:'Main section',separateSection:'Separate accounts',ownerTotal:'Equipment owner total',ownerWeekTotal:'Equipment owner total this week (approved)',sectionTotal:'Section total',prepared:'Prepared by',approvedBy:'Approved by',week:'Week',approved:'Approved',pending:'Awaiting approval',rejected:'Rejected',approve:'Approve',reject:'Reject',delete:'Delete',noData:'No data',saved:'Saved',fillRequired:'Fill required fields',badLogin:'Incorrect sign-in details',roleOwner:'Company owner',roleSupervisor:'Site supervisor',roleAccountant:'Accountant',roleHr:'HR',roleContractor:'Contractor / equipment owner',myEquipment:'My equipment and account only',allEquipment:'All equipment and accounts',permOwners:'Suppliers / equipment owners & unified equipment',permProjects:'Projects & sites',projects:'Projects',permLogs:'Daily logs',permReport:'Report',permApprovals:'Approvals and audit',permLate_logs:'Forgotten logs over 48 hours',halfDay:'Half day',fullDay:'Full day',meter:'Meter',by:'by',registeredBy:'Registered by',copied:'Summary copied',confirmDelete:'Delete this record?',confirmReset:'Reset trial data?',siteOnly:'The site supervisor logs only at his assigned projects and does not see rates, reports or statements.',repeatCount:'Number of registrations',contractorHint:'Your private account: you see and log only your equipment, its logs and your account, and no other contractor. A log you enter yourself needs both monitor and supervisor approval.',myWeekLogs:'My equipment logs this week',myWeekLogsHint:'Only your own equipment logs in your private account; no other contractor logs are shown.',myWeekTotal:'My approved logs total this week',noWeekLogs:'No logs for your equipment this week',lateLog:'Forgotten log',lateReason:'Reason for delay',lateLogHint:'Forgotten log with a past date: enter the reason for delay. Logs by the company owner, system administrator, site engineer and monitor are approved immediately; an equipment-owner log awaits monitor and supervisor approval.',lateReasonRequired:'Enter the reason for the forgotten log delay',futureDate:'A log cannot be recorded with a future date',savedPendingApproval:'Saved awaiting approval by the company owner or a supervisor/monitor with approvals permission; it will not enter the report before approval',awaitingOwnerApproval:'Awaiting approval by the company owner or an authorized supervisor/monitor (not the recorder)',ownerApprovalOnly:'Forgotten logs are approved by the company owner or an authorized supervisor/monitor; the recorder cannot approve his own log',drivers:'Company drivers',permDrivers:'Company drivers & equipment',driversTitle:'Company drivers and equipment',driversHint:'Each driver is linked to his vehicle or equipment; his work is logged by trips or hours by the site supervisor, and a driver-fault violation is deducted from his salary.',driver:'Driver',addDriver:'Add driver',driverName:'Driver name',salary:'Basic salary',vehicle:'Vehicle / equipment',addVehicle:'Add company vehicle / equipment',vehicleName:'Vehicle / equipment name',plate:'Plate / code',vehicleType:'Type',typeVehicle:'Vehicle',typeEquipment:'Equipment',logDriverWork:'Log driver work',drvLogHint:'Only the site supervisor logs, at his site only, by trips or hours depending on the work. New logs await approval and do not enter the report before approval.',trips:'Number of trips',saveDriverWork:'Save work',driverLogs:'Driver work',violations:'Driver violations',violationsHint:'A driver-fault violation is deducted from his salary and shown in the report; one not his fault is borne by the company and not deducted.',addViolation:'Record violation',violationType:'Violation type',violationAmount:'Violation amount (SAR)',driverFaultLabel:'Responsibility',driverFault:'Driver fault — deducted from him',notDriverFault:'Not his fault — company bears it',deducted:'Violations deducted',companyBears:'Borne by company',netSalary:'Net after deduction',driversReport:'Company drivers final report',driversReportHint:'Print, PDF and Excel are for the final report only on A4: each driver trips and hours, deducted violations, salary and net. Approved work only.',totalTrips:'Total trips',totalHours:'Total hours',remainingCarried:'Remaining carried to next month',vSpeed:'Speeding',vSignal:'Red light',vParking:'Wrong parking',vBelt:'Seat belt',vPhone:'Phone',vOverload:'Overload',vOther:'Other',tripsOrHours:'Enter trips or hours',companyLogo:'Company logo',logoHint:'Upload the company logo once; it appears in the app and prints in the final A4 report, PDF and Excel. Only the company owner can upload or remove it.',uploadLogo:'Upload / change logo',removeLogo:'Remove logo',logoSaved:'Logo saved',logoRemoved:'Logo removed',logoBad:'Choose a valid logo image',createAccount:'Create new account',forgotPin:'Forgot password / reset password',createAccountHint:'Your request goes to the company owner/system admin for approval; the account will not work before approval. A temporary password is handed to you after approval.',resetHint:'Your request goes to the company owner/system admin, who resets your password and hands it to you directly. The password is not changed here.',fullName:'Full name',requestedRole:'Account type',phoneOptional:'Mobile number (optional)',sendRequest:'Send request',requestSent:'Request sent. The company owner/system admin will respond after review.',requestFailed:'Request was not sent; check the details and try again.',accountRequests:'Account & reset requests',accountRequestsHint:'Pending account-creation and password-reset requests. Approving prepares the account details below; you choose the site/equipment owner and temporary password.',createRequest:'Account creation request',resetRequest:'Password reset request',noRequests:'No pending requests',prepareApprove:'Approve & prepare account',prepareReset:'Prepare Password reset',markDone:'Mark processed',statement:'Account statement',permStatement:'Equipment owners account statement',statementHint:'Statement for one equipment owner: approved logs only in the selected period, with rate, amount and period total. The accountant or company owner/system administrator can prepare it; a contractor sees only his own statement, and prices are hidden from unauthorized users.',statementOwner:'Equipment owner',statementPeriod:'Statement period (weekly by default)',statementTotal:'Statement total for period',noStatement:'No approved logs in this period',dualApproval:'Dual approval: monitor + supervisor',monitorApproval:'Monitor approval',supervisorApproval:'Supervisor approval',approvedByName:'Approved by',remainingApproval:'Remaining',savedDualApproval:'Saved awaiting both monitor and supervisor approval; it will not enter the statement or report before both approvals',savedApprovedOwner:'Saved as approved immediately with no approval needed',awaitingDualApproval:'Awaiting both monitor and supervisor approval (not the log owner)',dualApprovalOnly:'An equipment-owner log is approved only by both the monitor and supervisor; the log owner cannot approve his own log',ownEquipmentOnly:'An equipment owner logs only his own equipment',edit:'Edit',editLog:'Edit daily log',saveEdit:'Save edit',cancelEdit:'Cancel edit',logEdited:'Daily log edited and recorded in the audit log',logEditedDual:'Daily log edited and recorded in the audit log; it is awaiting both monitor and supervisor approval again',editRequestSent:'Edit request sent to the system administrator; the log is unchanged until approved',editRequests:'Daily-log edit requests',editRequestBy:'Edit requested by',beforeEdit:'Before',afterEdit:'After',awaitingEditApproval:'Edit request awaiting system administrator approval',approveEdit:'Approve edit',rejectEdit:'Reject edit',editApprovedMsg:'Edit approved, applied and recorded in the audit log',editRejectedMsg:'Edit request rejected and recorded in the audit log'}};
const t=k=>(I[lang]&&I[lang][k])||I.ar[k]||k;
const money=n=>Number(n||0).toLocaleString('en-US',{maximumFractionDigits:2});
const ownerById=id=>DB.owners.find(o=>o.id===id), eqById=id=>DB.equipment.find(e=>e.id===id), siteById=id=>DB.sites.find(s=>s.id===id), userById=id=>DB.users.find(u=>u.id===id);
// تجميع المورد الواحد المسجل بأكثر من صيغة اسم (مثل: أبو أسد / أبو أسد الباكستاني، فارس الإنجاز / شركة فارس الإنجاز)
// في إجمالي واحد وكارت واحد، من غير تغيير البيانات الأصلية.
const OWNER_NAME_DESCRIPTORS=new Set(['الباكستاني','الباكستانيه','المصري','المصريه','السعودي','السعوديه','اليمني','اليمنيه','السوري','السوريه','الاردني','الاردنيه','السوداني','السودانيه','الهندي','الهنديه','البنغالي','البنغاليه','الفلبيني','الفلبينيه','النيبالي','النيباليه','الافغاني','الافغانيه','الاثيوبي','الاثيوبيه','التشادي','التشاديه','النيجيري','النيجيريه']);
function normalizeOwnerName(name){return String(name||'').trim().replace(/[\u064B-\u0652\u0640]/g,'').replace(/[إأآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/ؤ/g,'و').replace(/ئ/g,'ي').replace(/\s+/g,' ');}
function ownerGroupKey(name){let parts=normalizeOwnerName(name).split(' ').filter(Boolean);while(parts.length>1&&['شركه','مؤسسه','موسسه'].includes(parts[0]))parts.shift();while(parts.length>1&&OWNER_NAME_DESCRIPTORS.has(parts[parts.length-1]))parts.pop();return parts.join(' ');}
function sameOwnerGroup(a,b){const ka=ownerGroupKey(a?.name||a),kb=ownerGroupKey(b?.name||b);return !!ka&&ka===kb;}
function mergedOwnerIds(owner){if(!owner)return[];return DB.owners.filter(o=>sameOwnerGroup(o,owner)).map(o=>o.id);}
function mergedOwnerName(owner){const names=DB.owners.filter(o=>sameOwnerGroup(o,owner)).map(o=>o.name);return names.sort((a,b)=>a.length-b.length)[0]||owner?.name||'';}
function mergeOwnerGroups(groups){const map=new Map();(groups||[]).forEach(g=>{const key=ownerGroupKey(g.owner.name)+'\u0000'+(g.owner.separate?'1':'0');const m=map.get(key);if(!m){map.set(key,{...g,ownerIds:[g.owner.id],owner:{...g.owner,name:mergedOwnerName(g.owner)}});return;}m.ownerIds.push(g.owner.id);m.eqs=[...m.eqs,...g.eqs];['total','hours','idle','gravel','soil','tripAmount','materialAmount','transportAmount','ownerTripAmount'].forEach(k=>m[k]+=Number(g[k]||0));m.siteCounts=mergeSiteLogCounts([...(m.siteCounts||[]),...(g.siteCounts||[])]);m.sites=m.siteCounts.map(siteCountText);});return [...map.values()];}
function audit(action){DB.audit.unshift({id:nid('aud'),actor:me?nameTitle(me):'—',actor_id:me?me.id:null,action,created_at:new Date().toISOString()});}
function isOwner(){return me&&me.role==='owner';}
function canManagePermissions(u=me){if(!u||u.role!=='owner')return false;if(typeof u.can_manage_permissions==='boolean')return u.can_manage_permissions;const n=String(u.name||'').trim(),title=String(u.job_title||'').trim();return (n==='بسام إبراهيم محمد خليل'&&title==='مدير النظام')||(n==='محمد مفرح محمد درويش'&&title==='صاحب الشركة');}
function isContractor(){return me&&me.role==='contractor';}
const AUTO_APPROVED_TITLES=['صاحب الشركة','مدير النظام','مهندس موقع','مراقب'];
function isAutoApprovedRecorder(u=me){return !!u&&u.role!=='contractor'&&(u.role==='owner'||AUTO_APPROVED_TITLES.includes(String(u.job_title||'').trim()));}
function isAccountant(){return me&&me.role==='accountant';}
function hasPerm(s){if(!me)return false;if(isOwner())return true;if(me.role==='supervisor'&&(s==='report'||s==='statement'))return false;if(s==='statement'&&(isContractor()||isAccountant()))return true;if(s==='logs'&&isContractor())return true;return (me.permissions||[]).includes(s);}
function visibleOwners(){if(!me||!(hasPerm('owners')||hasPerm('projects')||hasPerm('logs')||hasPerm('report')||hasPerm('statement')||hasPerm('approvals')))return [];if(isContractor())return DB.owners.filter(o=>o.id===me.owner_id);return DB.owners;}
function visibleEquipment(){const ids=visibleOwners().map(o=>o.id);return DB.equipment.filter(e=>ids.includes(e.owner_id));}
function mySiteIds(u=me){if(!u)return[];const ids=Array.isArray(u.site_ids)?u.site_ids.filter(Boolean):[];return ids.length?ids:(u.site_id?[u.site_id]:[]);}
function visibleLogs(){const ids=visibleEquipment().map(e=>e.id);let logs=DB.logs.filter(l=>ids.includes(l.equipment_id));if(me.role==='supervisor')logs=logs.filter(l=>mySiteIds().includes(l.site_id));return logs;}
function canSeeMoney(){if(!me||me.role==='supervisor')return false;return isOwner()||isContractor()||hasPerm('report')||hasPerm('owners')||hasPerm('statement')||hasPerm('drivers');}
function eqOwnership(e){return e?.ownership_type||(ownerById(e?.owner_id)?.name==='الشركة'?'company':'rented');}
function materialSupplier(l,e=eqById(l?.equipment_id)){const id=l?.material_supplier_id||e?.owner_id||'';return{id,name:l?.material_supplier_name||ownerById(id)?.name||'—'};}
function materialTransporter(l,e=eqById(l?.equipment_id)){const type=l?.material_transporter_type==='other'?'other':'equipment_owner';if(type==='equipment_owner'){const id=e?.owner_id||'';return{type,id,name:ownerById(id)?.name||'صاحب المعدات'};}const id=l?.material_transporter_id||'';return{type,id,name:l?.material_transporter_name||ownerById(id)?.name||'غيره'};}
const DEFAULT_PAYMENT_TERMS='أسبوعي';
function paymentTerms(x){const o=typeof x==='string'?ownerById(x):x;return String(o?.payment_terms||'').trim()||DEFAULT_PAYMENT_TERMS;}
function supplierOwnerId(l,e=eqById(l?.equipment_id)){if(l?.material_supplier_id)return l.material_supplier_id;return l?.material_supplier_name?'':(e?.owner_id||'');}
function transporterOwnerId(l,e=eqById(l?.equipment_id)){if((l?.material_transporter_type||'equipment_owner')!=='other')return e?.owner_id||'';return l?.material_transporter_id||'';}
function overtimeRateFor(dailyRate){return Math.max(0,Number(dailyRate||0))/8;}
function effectiveRates(l,e){
 // أسعار متفق عليها مع بسام، تصلح حتى لو المعدة مسجلة بسعر رمزي/قديم:
 // كرين أبو بدر 450/يوم، رصاصة 360/يوم (45/ساعة)، ساطحة عادل المحجوب 100/ساعة (5 ساعات = 500)
 let daily=Number(l.daily_rate??e?.daily_rate??0);
 let billing=l.billing_unit||e?.billing_unit||'day';
 let rate=Number(l.unit_rate??e?.unit_rate??daily);
 const name=String(e?.name||l.equipment_name||''),ownerName=String(ownerById(e?.owner_id)?.name||'');
 if(name.includes('كرين')){daily=450;billing='day';rate=450;}
 else if(name.includes('رصاصة')){daily=360;if(billing==='day')rate=360;}
 else if(ownerName.includes('عادل')&&(name.includes('ساطحة')||name.includes('سطحة'))){daily=800;billing='hour';rate=100;}
 return{daily,billing,rate};
}
function logCalc(l,e=eqById(l.equipment_id)){
 const {daily,billing:effBilling,rate:effRate}=effectiveRates(l,e);
 const gravelTrips=Number(l.gravel_trips||0),soilTrips=Number(l.soil_trips||0);
 const gravelPrice=Number(l.gravel_trip_price??gravelTripPriceDefault),soilPrice=Number(l.soil_trip_price??soilTripPriceDefault);
 const gravelMaterialPrice=Math.min(Math.max(0,Number(l.gravel_material_price||0)),Math.max(0,gravelPrice));
 const soilMaterialPrice=Math.min(Math.max(0,Number(l.soil_material_price||0)),Math.max(0,soilPrice));
 const gravelTransportPrice=Math.max(0,gravelPrice-gravelMaterialPrice),soilTransportPrice=Math.max(0,soilPrice-soilMaterialPrice);
 const materialAmount=gravelTrips*gravelMaterialPrice+soilTrips*soilMaterialPrice;
 const transportAmount=gravelTrips*gravelTransportPrice+soilTrips*soilTransportPrice;
 const tripAmount=materialAmount+transportAmount;
 const supplier=materialSupplier(l,e),transporter=materialTransporter(l,e),ownerId=e?.owner_id||'';
 const ownerTripAmount=(supplier.id&&supplier.id===ownerId?materialAmount:0)+(transporter.type==='equipment_owner'||(transporter.id&&transporter.id===ownerId)?transportAmount:0);
 const externalMaterialAmount=supplier.id&&supplier.id===ownerId?0:materialAmount;
 const externalTransportAmount=transporter.type==='equipment_owner'||(transporter.id&&transporter.id===ownerId)?0:transportAmount;
 const trip={tripAmount,gravelTrips,soilTrips,gravelPrice,soilPrice,gravelMaterialPrice,soilMaterialPrice,gravelTransportPrice,soilTransportPrice,materialAmount,transportAmount,ownerTripAmount,externalMaterialAmount,externalTransportAmount,supplier,transporter};
 if(l.calc_mode!=='spec'){const overtime=Number(l.overtime_hours||0),otRate=overtimeRateFor(daily),gross=(Number(l.hours||0)/8)*daily+overtime*otRate;return{gross,...trip,net:gross+ownerTripAmount,totalCost:gross+tripAmount,regular:Number(l.hours||0),overtime,overtimeRate:otRate,overtimeAmount:overtime*otRate,downtime:Number(l.idle_hours||0),rate:daily};}
 const billing=effBilling,rate=effRate,otRate=overtimeRateFor(daily);
 const regular=Number(l.regular_hours??l.hours??0),overtime=Number(l.overtime_hours||0),downtime=Number(l.downtime_hours??l.idle_hours??0);
 const gross=(billing==='hour'?regular*rate:billing==='month'?rate/30:(regular/8)*rate)+overtime*otRate;
 return{gross,...trip,net:gross+ownerTripAmount,totalCost:gross+tripAmount,regular,overtime,overtimeRate:otRate,overtimeAmount:overtime*otRate,downtime,rate};}
function materialAccountRows(logs){
 const suppliers=new Map(),transporters=new Map();
 (logs||[]).forEach(l=>{const e=eqById(l.equipment_id),c=logCalc(l,e);if(!c.gravelTrips&&!c.soilTrips)return;
  const sk=ownerGroupKey(c.supplier.name)||((c.supplier.id||'')+'\u0000'+c.supplier.name);const sup=suppliers.get(sk)||{id:c.supplier.id,name:mergedOwnerName(ownerById(c.supplier.id)||{name:c.supplier.name}),payment_terms:paymentTerms(c.supplier.id),gravel:0,soil:0,materialAmount:0,logs:0};sup.gravel+=c.gravelTrips;sup.soil+=c.soilTrips;sup.materialAmount+=c.materialAmount;sup.logs++;suppliers.set(sk,sup);
  const tk=c.transporter.type+'\u0000'+(ownerGroupKey(c.transporter.name)||c.transporter.name);const tr=transporters.get(tk)||{type:c.transporter.type,id:c.transporter.id,name:mergedOwnerName(ownerById(c.transporter.id)||{name:c.transporter.name}),payment_terms:paymentTerms(c.transporter.id),gravel:0,soil:0,transportAmount:0,logs:0};tr.gravel+=c.gravelTrips;tr.soil+=c.soilTrips;tr.transportAmount+=c.transportAmount;tr.logs++;transporters.set(tk,tr);});
 return{materialAccounts:[...suppliers.values()],transportAccounts:[...transporters.values()]};}

function weeklyEntryStatus(x){return iso(new Date())>x.week_end?'مستحق':'جارٍ';}
function computeWeeklyEntry(owner,weekStartIso){
 const from=weekStartIso,to=iso(addDays(new Date(weekStartIso+'T12:00:00'),6));
 let equipmentAmount=0,materialAmount=0,transportAmount=0,gravel=0,soil=0,hours=0;const logIds=new Set();
 DB.logs.filter(l=>l.approval_status==='approved'&&l.work_date>=from&&l.work_date<=to).forEach(l=>{
  const e=eqById(l.equipment_id),c=logCalc(l,e);let contributes=false;
  if(e?.owner_id===owner.id){equipmentAmount+=c.gross;hours+=Number(l.hours||0);contributes=true;}
  if(supplierOwnerId(l,e)===owner.id){materialAmount+=c.materialAmount;contributes=true;}
  if(transporterOwnerId(l,e)===owner.id){transportAmount+=c.transportAmount;contributes=true;}
  if(contributes){logIds.add(l.id);gravel+=c.gravelTrips;soil+=c.soilTrips;}
 });
 const subtotal=equipmentAmount+materialAmount+transportAmount;
 return {id:'weekly-'+owner.id+'-'+from,entry_no:'WK-'+from.replaceAll('-','')+'-'+owner.id,owner_id:owner.id,supplier_name:owner.name,week_start:from,week_end:to,payment_terms:paymentTerms(owner),equipment_amount:equipmentAmount,material_amount:materialAmount,transport_amount:transportAmount,subtotal,vat_amount:0,total_amount:subtotal,logs_count:logIds.size,gravel_trips:gravel,soil_trips:soil,hours};
}
function normalizeWeeklyEntry(x){const o=ownerById(x.owner_id);return {...x,supplier_name:x.supplier_name||o?.name||'',payment_terms:String(x.payment_terms||'').trim()||paymentTerms(o),equipment_amount:Number(x.equipment_amount||0),material_amount:Number(x.material_amount||0),transport_amount:Number(x.transport_amount||0),subtotal:Number(x.subtotal||0),vat_amount:0,total_amount:Number(x.subtotal||0),logs_count:Number(x.logs_count||0),gravel_trips:Number(x.gravel_trips||0),soil_trips:Number(x.soil_trips||0),hours:Number(x.hours||0)};}
function weeklyEntriesInRange(range,ownerId=''){
 const ownerFilterIds=ownerId?mergedOwnerIds(ownerById(ownerId)||{id:ownerId,name:''}):[];
 const owners=visibleOwners().filter(o=>!ownerId||ownerFilterIds.includes(o.id)||o.id===ownerId);
 const overlaps=x=>x.week_start<=range.to&&x.week_end>=range.from;
 // القيود الأسبوعية تتحسب دايمًا من اليوميات الحالية بالأسعار الصحيحة ومن غير ضريبة،
 // حتى لو القيود المحفوظة على الخادم قديمة (سعر رمزي/ضريبة/يوم كامل لساعات جزئية).
 const weeks=new Set();let d=satOf(new Date(range.from+'T12:00:00'));const end=new Date(range.to+'T12:00:00');
 while(d<=end){weeks.add(iso(d));d=addDays(d,7);}
 let rows=owners.flatMap(o=>[...weeks].map(w=>computeWeeklyEntry(o,w))).filter(x=>overlaps(x));
 const merged=new Map();rows.forEach(x=>{const key=ownerGroupKey(x.supplier_name)+'\u0000'+x.week_start+'\u0000'+x.week_end;const m=merged.get(key);if(!m){merged.set(key,{...x,supplier_name:mergedOwnerName(ownerById(x.owner_id)||{name:x.supplier_name})});return;}['equipment_amount','material_amount','transport_amount','subtotal','total_amount','logs_count','gravel_trips','soil_trips','hours'].forEach(k=>m[k]=Number(m[k]||0)+Number(x[k]||0));});
 return [...merged.values()].sort((a,b)=>a.week_start.localeCompare(b.week_start)||a.supplier_name.localeCompare(b.supplier_name));
}
function weeklyEntriesHTML(range,ownerId='',onlyActive=true){
 let rows=weeklyEntriesInRange(range,ownerId);if(onlyActive)rows=rows.filter(x=>x.logs_count>0||x.subtotal!==0);
 if(!rows.length)return '';
 return `<div class="section-head">القيود الأسبوعية التلقائية لمستخلصات الموردين / أصحاب المعدات</div><div class="table-wrap"><table class="report"><tr><th>المورد / صاحب المعدة</th><th>الأسبوع</th><th>شروط الدفع</th><th>يوميات</th><th>معدات</th><th>مواد</th><th>نقل</th><th>الإجمالي (${t('sar')})</th><th>الحالة</th></tr>${rows.map(x=>`<tr><td>${esc(x.supplier_name)}</td><td>${esc(x.week_start)} ← ${esc(x.week_end)}</td><td>${esc(x.payment_terms)}</td><td>${money(x.logs_count)}</td><td>${money(x.equipment_amount)}</td><td>${money(x.material_amount)}</td><td>${money(x.transport_amount)}</td><td>${money(x.total_amount)}</td><td>${weeklyEntryStatus(x)}</td></tr>`).join('')}<tr class="subtotal"><td colspan="3">إجمالي القيود الأسبوعية</td><td>${money(rows.reduce((a,x)=>a+x.logs_count,0))}</td><td>${money(rows.reduce((a,x)=>a+x.equipment_amount,0))}</td><td>${money(rows.reduce((a,x)=>a+x.material_amount,0))}</td><td>${money(rows.reduce((a,x)=>a+x.transport_amount,0))}</td><td>${money(rows.reduce((a,x)=>a+x.total_amount,0))}</td><td></td></tr></table></div>`;
}
function weeklyEntryText(x){return 'قيد أسبوعي تلقائي — '+x.supplier_name+' — '+x.week_start+' ← '+x.week_end+' — شروط الدفع: '+x.payment_terms+' — معدات '+money(x.equipment_amount)+' · مواد '+money(x.material_amount)+' · نقل '+money(x.transport_amount)+' · الإجمالي '+money(x.total_amount)+' '+t('sar')+' — '+weeklyEntryStatus(x);}
function materialInfoText(l,e=eqById(l?.equipment_id),withMoney=canSeeMoney()){const c=logCalc(l,e);if(!c.gravelTrips&&!c.soilTrips)return '';return 'مورد المواد: '+c.supplier.name+' · النقل: '+(c.transporter.type==='equipment_owner'?'صاحب المعدات ('+c.transporter.name+')':'غيره ('+c.transporter.name+')')+(withMoney?' · قيمة المادة '+money(c.materialAmount)+' '+t('sar')+' · قيمة النقل '+money(c.transportAmount)+' '+t('sar'):'');}
function weekRange(){return {from:iso(weekStart),to:iso(addDays(weekStart,6))};}
function periodRange(){
 if(reportType==='day'){const d=iso(reportAnchor);return {from:d,to:d};}
 if(reportType==='month'){const f=new Date(reportAnchor.getFullYear(),reportAnchor.getMonth(),1);const l=new Date(reportAnchor.getFullYear(),reportAnchor.getMonth()+1,0);return {from:iso(f),to:iso(l)};}
 if(reportType==='custom'){let a=customFrom||iso(new Date()),b=customTo||a;if(a>b)[a,b]=[b,a];return {from:a,to:b};}
 const s=satOf(reportAnchor);return {from:iso(s),to:iso(addDays(s,6))};
}
function periodLabel(){const r=periodRange();const name=t(reportType==='day'?'periodDay':reportType==='month'?'periodMonth':reportType==='custom'?'periodCustom':'periodWeek');return name+' — '+r.from+(r.from===r.to?'':' ← '+r.to);}
function logsInRange(r){return visibleLogs().filter(l=>l.work_date>=r.from&&l.work_date<=r.to);}
function weekLogs(){return logsInRange(weekRange());}
function siteLogCounts(logs){const counts=new Map();(logs||[]).forEach(l=>{const id=l.site_id||'—',name=siteById(l.site_id)?.name||'—',key=id+'\u0000'+name;const x=counts.get(key)||{id,name,count:0};x.count++;counts.set(key,x);});return [...counts.values()];}
function mergeSiteLogCounts(items){const counts=new Map();(items||[]).forEach(x=>{const key=(x.id||'—')+'\u0000'+x.name;const y=counts.get(key)||{id:x.id,name:x.name,count:0};y.count+=Number(x.count||0);counts.set(key,y);});return [...counts.values()];}
function siteCountText(x){return x.name+' ('+x.count+' '+(lang==='ar'?(x.count===1?'يومية':'يوميات'):(x.count===1?'log':'logs'))+')';}
function selectedReportSiteText(d){if(!reportProjectId)return '';return siteCountText((d?.siteCounts||[]).find(x=>x.id===reportProjectId)||{id:reportProjectId,name:siteById(reportProjectId)?.name||'—',count:0});}
function reportData(range){
 const logs=logsInRange(range||periodRange()).filter(l=>l.approval_status==='approved'&&(!reportProjectId||l.site_id===reportProjectId));
 const groups=visibleOwners().map(o=>{
   const eqs=DB.equipment.filter(e=>e.owner_id===o.id).map(e=>{
     const ls=logs.filter(l=>l.equipment_id===e.id);
     const hours=ls.reduce((s,l)=>s+Number(l.hours||0),0), idle=ls.reduce((s,l)=>s+Number(l.idle_hours||0),0);
     const amount=ls.reduce((s,l)=>s+logCalc(l,e).net,0),gravel=ls.reduce((s,l)=>s+Number(l.gravel_trips||0),0),soil=ls.reduce((s,l)=>s+Number(l.soil_trips||0),0),tripAmount=ls.reduce((s,l)=>s+logCalc(l,e).tripAmount,0),materialAmount=ls.reduce((s,l)=>s+logCalc(l,e).materialAmount,0),transportAmount=ls.reduce((s,l)=>s+logCalc(l,e).transportAmount,0),ownerTripAmount=ls.reduce((s,l)=>s+logCalc(l,e).ownerTripAmount,0);
     const siteCounts=siteLogCounts(ls),accounts=materialAccountRows(ls);
     return {eq:e,hours,idle,days:hours/8,amount,gravel,soil,tripAmount,materialAmount,transportAmount,ownerTripAmount,...accounts,logs:ls.length,siteCounts,sites:siteCounts.map(siteCountText),registrars:[...new Set(ls.map(l=>nameTitle(userById(l.created_by))))].join('، ')};
   }).filter(x=>x.logs>0);
   const siteCounts=mergeSiteLogCounts(eqs.flatMap(x=>x.siteCounts));
   return {owner:o,eqs,total:eqs.reduce((s,x)=>s+x.amount,0),hours:eqs.reduce((s,x)=>s+x.hours,0),idle:eqs.reduce((s,x)=>s+x.idle,0),gravel:eqs.reduce((s,x)=>s+x.gravel,0),soil:eqs.reduce((s,x)=>s+x.soil,0),tripAmount:eqs.reduce((s,x)=>s+x.tripAmount,0),materialAmount:eqs.reduce((s,x)=>s+x.materialAmount,0),transportAmount:eqs.reduce((s,x)=>s+x.transportAmount,0),ownerTripAmount:eqs.reduce((s,x)=>s+x.ownerTripAmount,0),siteCounts,sites:siteCounts.map(siteCountText)};
 }).filter(g=>g.eqs.length);
 const mergedGroups=mergeOwnerGroups(groups);
 const main=mergedGroups.filter(g=>!g.owner.separate), sep=mergedGroups.filter(g=>g.owner.separate);
 const sum=a=>a.reduce((s,g)=>s+g.total,0);
 const externalMaterialAmount=logs.reduce((s,l)=>s+logCalc(l).externalMaterialAmount,0),externalTransportAmount=logs.reduce((s,l)=>s+logCalc(l).externalTransportAmount,0);
 return {groups:mergedGroups,main,sep,mainTotal:sum(main),sepTotal:sum(sep),ownersTotal:sum(mergedGroups),externalMaterialAmount,externalTransportAmount,grand:sum(mergedGroups)+externalMaterialAmount+externalTransportAmount,logsCount:logs.length,siteCounts:siteLogCounts(logs),...materialAccountRows(logs)};
}
function applyLang(){
 document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';
 document.querySelectorAll('[data-i18n]').forEach(e=>e.textContent=t(e.dataset.i18n));
 document.querySelectorAll('[data-i18n-ph]').forEach(e=>e.placeholder=t(e.dataset.i18nPh));
 $('langBtn').textContent=lang==='ar'?'English':'العربية';
 localStorage.setItem('eq_lang',lang);
 const reqTitle=$('reqJobTitle');if(reqTitle){const cur=resolveJobTitle('reqJobTitle','reqJobTitleCustom');reqTitle.innerHTML=jobTitleOptions(cur,REGISTRATION_JOB_TITLES);$('reqJobTitleCustom').value=cur&&!REGISTRATION_JOB_TITLES.includes(cur)?cur:'';syncJobTitleCustom('reqJobTitle','reqJobTitleCustomWrap');}
 applyLogo();
 if(me)renderAll();
}
function tabsDef(){return [
 {id:'home',icon:'⌂',label:t('home'),show:true},
 {id:'owners',icon:'⚙',label:t('owners'),show:hasPerm('owners')},
 {id:'projects',icon:'📍',label:t('projects'),show:hasPerm('projects')},
 {id:'logs',icon:'▤',label:t('logs'),show:hasPerm('logs')},
 {id:'report',icon:'▦',label:t('weeklyReport'),show:hasPerm('report')},
 {id:'weeklyReports',icon:'🗂',label:'التقارير الأسبوعية',show:canWeeklyReports()},
 {id:'statement',icon:'🧾',label:t('statement'),show:hasPerm('statement')},
 {id:'drivers',icon:'🚚',label:t('drivers'),show:hasPerm('drivers')},
 {id:'approvals',icon:'✓',label:t('approvals'),show:hasPerm('approvals'),badge:DB.logs.filter(l=>l.approval_status==='pending').length+(isOwner()?DB.logs.filter(l=>l.pending_edit).length:0)+(DB.driverLogs||[]).filter(l=>l.approval_status==='pending').length},
 {id:'account',icon:'◉',label:t('myAccount'),show:true}
];}
let currentTab='home';
let approvalsRefreshing=false;
async function refreshApprovals(){if(!sb||!me||approvalsRefreshing||saving||saveTimer)return;approvalsRefreshing=true;try{const myId=me.id;await loadState();me=DB.users.find(u=>u.id===myId)||me;renderAll();}catch(e){console.error(e);}finally{approvalsRefreshing=false;}}
function showTab(id){
 const def=tabsDef().find(x=>x.id===id); if(!def||!def.show)id='home'; const enteringApprovals=id==='approvals'&&currentTab!=='approvals'; currentTab=id;
 document.querySelectorAll('.tabpage').forEach(p=>p.classList.toggle('hidden',p.id!=='tab-'+id));
 document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('active',b.dataset.tab===id));
 window.scrollTo(0,0);
 if(enteringApprovals)refreshApprovals();
}
function renderTabs(){
 $('tabs').innerHTML=tabsDef().filter(x=>x.show).map(x=>`<button data-tab="${x.id}"><span class="ic">${x.icon}</span>${esc(x.label)}${x.badge?`<span class="dot">${x.badge}</span>`:''}</button>`).join('');
 document.querySelectorAll('#tabs button').forEach(b=>b.onclick=()=>showTab(b.dataset.tab));
}
function roleName(r){return t('role'+r.charAt(0).toUpperCase()+r.slice(1));}
function displayTitle(u){
 const title=String(u?.job_title||'').trim();
 if(title)return titleLabel(title);
 // توافق مؤقت قبل تشغيل SQL المسميات: بسام مدير نظام بصلاحيات owner كاملة، وليس صاحب الشركة.
 if(u?.role==='owner'&&/^بسام(?:\s|$)/.test(String(u.name||'').trim()))return lang==='en'?'System administrator':'مدير النظام';
 return roleName(u.role);
}
const JOB_TITLES=['مراقب','مهندس موقع','مشرف موقع','محاسب','مدير النظام','صاحب الشركة','صاحب معدة/مقاول'];
const REGISTRATION_JOB_TITLES=['مراقب','مهندس موقع','مشرف موقع','محاسب','صاحب معدة/مقاول'];
const JOB_TITLES_EN={'مراقب':'Monitor','مهندس موقع':'Site engineer','مشرف موقع':'Site supervisor','محاسب':'Accountant','مدير النظام':'System administrator','صاحب الشركة':'Company owner','صاحب معدة/مقاول':'Equipment owner / contractor'};
function titleLabel(title){return lang==='en'?(JOB_TITLES_EN[title]||title):title;}
function nameTitle(u){if(!u)return '—';const title=String(u.job_title||'').trim()?titleLabel(String(u.job_title).trim()):displayTitle(u);return u.name+' — '+title;}
function jobTitleOptions(current,titles=JOB_TITLES){
 const cur=String(current||'').trim();
 const opts=[`<option value="">${lang==='en'?'By account type':'حسب نوع الحساب'}</option>`]
  .concat(titles.map(x=>`<option value="${esc(x)}" ${x===cur?'selected':''}>${esc(titleLabel(x))}</option>`))
  .concat([`<option value="__custom" ${cur&&!titles.includes(cur)?'selected':''}>${lang==='en'?'Custom title…':'مسمى مخصص…'}</option>`]);
 return opts.join('');
}
function resolveJobTitle(selId,customId){const v=$(selId).value;return v==='__custom'?$(customId).value.trim():v;}
function syncJobTitleCustom(selId,wrapId){$(wrapId).classList.toggle('hidden',$(selId).value!=='__custom');}
function statusName(s){return t('st'+s.charAt(0).toUpperCase()+s.slice(1));}
function chip(s){return `<span class="chip chip-${s}">${t(s)}</span>`;}
function repeatBadge(n){return n>1?` <span class="chip" title="${t('repeatCount')}">×${n}</span>`:'';}
function logCountFor(eqId){return visibleLogs().filter(l=>l.equipment_id===eqId).length;}


function canApproveLate(l){return !!me&&(isOwner()||(me.role==='supervisor'&&(me.permissions||[]).includes('approvals')&&l.created_by!==me.id));}
function isDualLog(l){return !!(l&&(l.requires_dual_approval||userById(l.created_by)?.role==='contractor'));}
function approvalSlot(u=me){if(!u||u.role!=='supervisor'||!(u.permissions||[]).includes('approvals'))return null;const title=String(u.job_title||'').trim();if(title==='مراقب')return 'monitor';if(title==='مشرف موقع')return 'supervisor';return null;}
function canApproveLog(l){if(!me||!l||l.approval_status!=='pending'||l.created_by===me.id)return false;if(isDualLog(l)){const slot=approvalSlot();return !!slot&&!l[slot+'_approved_by'];}return isOwner()||(me.permissions||[]).includes('approvals');}
function isSystemAdmin(u=me){return !!u&&u.role==='owner'&&String(u.job_title||'').trim()==='مدير النظام'&&canManagePermissions(u);}
function canEditLog(l){return !!l&&isAutoApprovedRecorder();}
function pendingEditInfo(l){if(!l?.pending_edit)return '';const p=l.pending_edit;return `<br><span class="chip chip-pending">${t('awaitingEditApproval')}</span><br><span class="muted">${t('editRequestBy')}: ${esc(nameTitle(userById(l.edit_requested_by)))}<br>${t('beforeEdit')}: ${esc(logSummary(l))}<br>${t('afterEdit')}: ${esc(logSummary(p))}</span>`;}
function logSummary(l){return (eqById(l.equipment_id)?.name||l.equipment_name||l.equipment_id)+' · '+(siteById(l.site_id)?.name||l.site_id)+' · '+l.work_date+' · '+l.hours+' '+t('hours')+' · '+statusName(l.status)+((Number(l.gravel_trips||0)||Number(l.soil_trips||0))?' · ردود بحص '+Number(l.gravel_trips||0)+' · ردود تراب '+Number(l.soil_trips||0)+' · '+materialInfoText(l,eqById(l.equipment_id),false):'');}
function startEditLog(id){const l=DB.logs.find(x=>x.id===id);if(!l||!canEditLog(l))return;editingLogId=id;showTab('logs');renderLogs();
 if($('logOwner'))$('logOwner').value=eqById(l.equipment_id)?.owner_id||'';renderLogs();$('logEquipment').value=l.equipment_id;$('logSite').value=l.site_id;$('logDate').value=l.work_date;$('logHours').value=l.hours;$('logIdle').value=l.idle_hours||0;
 $('logMeterStart').value=l.meter_start??'';$('logMeterEnd').value=l.meter_end??'';$('logStatus').value=l.status||'work';$('logNotes').value=l.notes||'';$('logLateReason').value=l.late_reason||'';
 $('logDriverName').value=l.driver_name||'';$('logOvertime').value=l.overtime_hours||0;$('logDowntime').value=l.downtime_hours??l.idle_hours??0;
 $('logGravelTrips').value=l.gravel_trips||0;$('logGravelPrice').value=l.gravel_trip_price??gravelTripPriceDefault;$('logGravelMaterialPrice').value=l.gravel_material_price||0;$('logSoilTrips').value=l.soil_trips||0;$('logSoilPrice').value=l.soil_trip_price??soilTripPriceDefault;$('logSoilMaterialPrice').value=l.soil_material_price||0;
 const sup=materialSupplier(l),tr=materialTransporter(l);$('logMaterialSupplier').value=sup.id||'';$('logMaterialSupplierName').value=sup.id?'':(l.material_supplier_name||'');$('logMaterialTransporterType').value=tr.type;$('logMaterialTransporter').value=tr.type==='other'?(tr.id||''):'';$('logMaterialTransporterName').value=tr.type==='other'&&!tr.id?(l.material_transporter_name||''):'';
 $('logGps').value=l.gps_location||'';logPhotoData=l.attachment_photo||'';$('logPhotoPreview').src=logPhotoData;$('logPhotoPreview').classList.toggle('hidden',!logPhotoData);syncLateReason();syncLogAuto();
 setLogMore(!!(Number(l.idle_hours||0)||l.meter_end!=null||(l.status&&l.status!=='work')||l.driver_name||Number(l.overtime_hours||0)||Number(l.downtime_hours||0)||Number(l.gravel_trips||0)||Number(l.soil_trips||0)||l.attachment_photo||l.gps_location));$('addLogBtn').textContent=t('saveEdit');$('cancelEditBtn').classList.remove('hidden');$('logMsg').textContent=t('editLog')+': '+logSummary(l);
 $('logFormCard').scrollIntoView({behavior:'smooth',block:'start'});}
function cancelEditLog(){editingLogId=null;setLogMore(false);logPhotoData='';if($('logPhotoPreview'))$('logPhotoPreview').classList.add('hidden');$('addLogBtn').textContent=t('saveLog');$('cancelEditBtn').classList.add('hidden');$('logMsg').textContent='';$('logNotes').value='';$('logLateReason').value='';}
function dualInfo(l){if(!isDualLog(l))return '';const slot=(label,id)=>`<span class="chip ${id?'chip-approved':'chip-pending'}">${label}: ${id?t('approvedByName')+' '+esc(nameTitle(userById(id))):t('remainingApproval')}</span>`;return `<br><span class="muted">${t('dualApproval')}</span><br>${slot(t('monitorApproval'),l.monitor_approved_by)} ${slot(t('supervisorApproval'),l.supervisor_approved_by)}`;}
function lateInfo(l){return l&&l.is_late?` <span class="chip">${t('lateLog')}</span><br><span class="muted">${t('lateReason')}: ${esc(l.late_reason||'—')}</span>`:'';}
function syncLateReason(){const d=$('logDate')?.value;const wrap=$('lateReasonWrap');if(wrap)wrap.classList.toggle('hidden',!(d&&d<iso(new Date())));}
function canLateOver48(u=me){return !!u&&(u.role==='owner'||(u.permissions||[]).includes('late_logs')||['مدير مشروع','مدير النظام','صاحب الشركة'].includes(String(u.job_title||'').trim()));}
function lateOver48Blocked(date,u=me){return !!u&&u.role==='supervisor'&&date<iso(addDays(new Date(),-2))&&!canLateOver48(u);}
function contractorWeekRange(){return {from:iso(contractorWeekStart),to:iso(addDays(contractorWeekStart,6))};}
function renderContractorWeek(){
 const card=$('contractorWeekCard'); if(!card)return;
 const show=isContractor()&&hasPerm('logs'); card.classList.toggle('hidden',!show); if(!show)return;
 // Isolation is enforced here as well as in visibleLogs(): only equipment owned by this contractor.
 const myEqIds=new Set(DB.equipment.filter(e=>e.owner_id===me.owner_id).map(e=>e.id));
 const r=contractorWeekRange();
 const logs=DB.logs.filter(l=>myEqIds.has(l.equipment_id)&&l.work_date>=r.from&&l.work_date<=r.to)
   .sort((a,b)=>a.work_date.localeCompare(b.work_date)||String(eqById(a.equipment_id)?.name||'').localeCompare(String(eqById(b.equipment_id)?.name||'')));
 const approved=logs.filter(l=>l.approval_status==='approved');
 const total=approved.reduce((sum,l)=>sum+logCalc(l).net,0);
 const hours=approved.reduce((sum,l)=>sum+Number(l.hours||0),0);
 const sites=[...new Set(logs.map(l=>siteById(l.site_id)?.name||'—'))];
 $('contractorWeekLine').textContent=`${t('week')}: ${r.from} ← ${r.to}`;
 $('contractorWeekLogs').innerHTML=logs.map(l=>{const e=eqById(l.equipment_id);const amount=logCalc(l,e).net;return `<div><strong>${esc(e?.name||'')}</strong> ${chip(l.approval_status)}<br>${l.work_date} · ${t('site')}: ${esc(siteById(l.site_id)?.name||'—')}<br>${money(l.hours)} ${t('hours')} (${money(Number(l.hours||0)/8)} ${t('days')}) · ${t('idleHours')}: ${money(l.idle_hours||0)} · ${statusName(l.status)} · ${money(amount)} ${t('sar')}${(Number(l.gravel_trips||0)||Number(l.soil_trips||0))?`<br>${esc(materialInfoText(l,e,true))}`:''}<br><span class="muted">${t('registeredBy')}: ${esc(nameTitle(userById(l.created_by)))}</span>${lateInfo(l)}${dualInfo(l)}</div>`;}).join('')||`<div class="empty-state">${t('noWeekLogs')}</div>`;
 $('contractorWeekTotal').textContent=money(total)+' '+t('sar');
 $('contractorWeekMeta').textContent=`${money(hours)} ${t('hours')} · ${money(hours/8)} ${t('days')}${sites.length?` · ${t('site')}: ${sites.join('، ')}`:''}`;
}
function renderHome(){
 const now=new Date();
 $('clock').textContent=now.toLocaleTimeString(lang==='ar'?'ar-SA':'en-US',{hour:'2-digit',minute:'2-digit'});
 $('todayLine').textContent=now.toLocaleDateString(lang==='ar'?'ar-SA':'en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
 $('headerUser').textContent=me?nameTitle(me):'';
 $('stEquipment').textContent=hasPerm('owners')||hasPerm('logs')?visibleEquipment().length:'—';
 $('stPending').textContent=hasPerm('approvals')?visibleLogs().filter(l=>l.approval_status==='pending').length+(DB.driverLogs||[]).filter(l=>l.approval_status==='pending').length:'—';
 $('stIdle').textContent=hasPerm('logs')||hasPerm('report')?weekLogs().reduce((s,l)=>s+Number(l.idle_hours||0),0):'—';
 const showGrand=isOwner()||hasPerm('report');
 $('stTotalWrap').style.visibility=showGrand?'visible':'hidden';
 $('stTotal').textContent=showGrand?money(reportData(weekRange()).grand)+' '+t('sar'):'—';
 $('homeAddLogBtn').classList.toggle('hidden',!hasPerm('logs'));
 $('homeOwnersBtn').classList.toggle('hidden',!hasPerm('owners'));
 $('homeReportBtn').classList.toggle('hidden',!hasPerm('report'));
 $('homeStatementBtn').classList.toggle('hidden',!hasPerm('statement'));
 if($('homeWeeklyReportsBtn'))$('homeWeeklyReportsBtn').classList.toggle('hidden',!canWeeklyReports());
 $('exceptionsCard').classList.toggle('hidden',!hasPerm('approvals'));
 const pend=visibleLogs().filter(l=>l.approval_status==='pending').length+(DB.driverLogs||[]).filter(l=>l.approval_status==='pending').length;
 const idle=weekLogs().filter(l=>Number(l.idle_hours||0)>=2).length;
 const brk=weekLogs().filter(l=>['breakdown','maintenance'].includes(l.status)).length;
 $('exceptions').innerHTML=
  `<div class="exception-row ${pend?'':'zero'}" data-goto="approvals"><span>${t('pendingLogs')}</span><span class="count">${pend}</span></div>
   <div class="exception-row ${idle?'':'zero'}" data-goto="logs"><span>${t('idleWeek')} ≥ 2</span><span class="count">${idle}</span></div>
   <div class="exception-row ${brk?'':'zero'}" data-goto="logs"><span>${t('stBreakdown')} / ${t('stMaintenance')}</span><span class="count">${brk}</span></div>
   ${isContractor()?`<div>${t('contractorHint')}</div>`:''}${me.role==='supervisor'?`<div>${t('siteOnly')}</div>`:''}`;
 renderDashboard();
 bindGoto();
 renderContractorWeek();
}
function renderDashboard(){
 const card=$('dashboardCard');if(!card)return;
 const show=canSeeMoney()||hasPerm('logs')||hasPerm('owners')||hasPerm('report');card.classList.toggle('hidden',!show);if(!show)return;
 const now=new Date(),from=iso(new Date(now.getFullYear(),now.getMonth(),1)),to=iso(new Date(now.getFullYear(),now.getMonth()+1,0));
 const logs=visibleLogs().filter(l=>l.approval_status==='approved'&&l.work_date>=from&&l.work_date<=to);
 const total=logs.reduce((sum,l)=>sum+logCalc(l).totalCost,0);
 const company=logs.filter(l=>eqOwnership(eqById(l.equipment_id))==='company').reduce((sum,l)=>sum+logCalc(l).totalCost,0);
 const rented=total-company,pending=visibleLogs().filter(l=>l.approval_status==='pending').length;
 const alerts=visibleEquipment().filter(e=>Number(e.current_meter||0)-Number(e.last_maintenance_meter||0)>=250);
 const gravel=logs.reduce((s,l)=>s+Number(l.gravel_trips||0),0),soil=logs.reduce((s,l)=>s+Number(l.soil_trips||0),0),tripAmount=logs.reduce((s,l)=>s+logCalc(l).tripAmount,0);
 $('dashStats').innerHTML=[['إجمالي مصروفات المعدات المعتمدة',canSeeMoney()?money(total)+' '+t('sar'):'—'],['تكلفة معدات الشركة',canSeeMoney()?money(company)+' '+t('sar'):'—'],['مستحقات الموردين',canSeeMoney()?money(rented)+' '+t('sar'):'—'],['ردود بحص / تراب',money(gravel)+' / '+money(soil)],['قيمة الردود',canSeeMoney()?money(tripAmount)+' '+t('sar'):'—'],['يوميات بانتظار الاعتماد',pending],['تنبيهات صيانة',alerts.length]].map(([a,b])=>`<div class="stat"><b>${b}</b><span>${a}</span></div>`).join('');
 const sites=me.role==='supervisor'?DB.sites.filter(x=>mySiteIds().includes(x.id)):DB.sites;
 const bySite=sites.map(site=>({site,total:logs.filter(l=>l.site_id===site.id).reduce((sum,l)=>sum+logCalc(l).totalCost,0)}));
 const max=Math.max(1,...bySite.map(x=>x.total));
 $('dashChart').innerHTML=canSeeMoney()?(bySite.map(x=>`<div class="bar-row"><span>${esc(x.site.name)}</span><div class="bar"><i style="width:${x.total/max*100}%"></i></div><b>${money(x.total)}</b></div>`).join('')||`<div class="empty-state">${t('noData')}</div>`):'<div class="muted">التكاليف مخفية عن هذا الحساب</div>';
 $('maintAlerts').innerHTML=alerts.map(e=>`<div>⚠️ <strong>${esc(e.name)}</strong> — العداد ${money(e.current_meter)}، آخر صيانة ${money(e.last_maintenance_meter)}، تجاوز ${money(Number(e.current_meter||0)-Number(e.last_maintenance_meter||0))} ساعة</div>`).join('')||'<div class="muted">لا توجد تنبيهات صيانة</div>';
}
function renderProjects(){
 const list=$('projectsList');if(!list)return;
 const q=($('projSearch').value||'').trim();
 const sites=me.role==='supervisor'?DB.sites.filter(x=>mySiteIds().includes(x.id)):DB.sites;
 list.innerHTML=sites.filter(x=>!q||JSON.stringify(x).includes(q)).map(x=>`<div><strong>${esc(x.name)}</strong> <span class="chip">${esc(x.status||'نشط')}</span><br>${esc(x.city_district||'—')} · GPS ${esc(x.gps_coordinates||'—')}<br>مهندس الموقع: ${esc(x.site_engineer||'—')}${(isOwner()||hasPerm('projects'))?`<div class="row" style="margin-top:6px"><button class="secondary" data-edit-project="${x.id}">تعديل</button>${isOwner()?`<button class="danger" data-del-project="${x.id}">حذف</button>`:''}</div>`:''}</div>`).join('')||`<div class="empty-state">${t('noData')}</div>`;
 $('projectFormCard').style.display=(isOwner()||hasPerm('projects'))?'':'none';
 document.querySelectorAll('[data-edit-project]').forEach(b=>b.onclick=()=>{const x=siteById(b.dataset.editProject);editingProjectId=x.id;$('projName').value=x.name;$('projCity').value=x.city_district||'';$('projGps').value=x.gps_coordinates||'';$('projEngineer').value=x.site_engineer||'';$('projStatus').value=x.status||'نشط';$('projectFormCard').scrollIntoView({behavior:'smooth'});});
 document.querySelectorAll('[data-del-project]').forEach(b=>b.onclick=()=>{if(confirm(t('confirmDelete'))){DB.sites=DB.sites.filter(x=>x.id!==b.dataset.delProject);audit('حذف مشروع/موقع');save();renderAll();}});
}
function bindGoto(){document.querySelectorAll('[data-goto]').forEach(b=>b.onclick=()=>showTab(b.dataset.goto));}
function renderOwners(){
 const q=($('eqSearch').value||'').trim(),ownF=$('eqOwnershipFilter')?.value||'';
 const totals={};reportData().groups.forEach(g=>(g.ownerIds||[g.owner.id]).forEach(id=>totals[id]=g));
 $('ownersList').innerHTML=visibleOwners().map(o=>{
   const eqs=DB.equipment.filter(e=>e.owner_id===o.id).filter(e=>(!ownF||eqOwnership(e)===ownF)&&(!q||e.name.includes(q)||o.name.includes(q)||String(e.plate_serial||'').includes(q)));
   if(q&&!eqs.length)return '';
   const acct=DB.users.find(u=>u.role==='contractor'&&u.owner_id===o.id);
   return `<div><strong>${esc(o.name)}</strong> <span class="chip">${o.separate?t('separateAccount'):t('mainAccount')}</span>
   ${canSeeMoney()?`<div class="muted">المسؤول: ${esc(o.contact_person||'—')} · ${esc(o.phone||'—')} · الضريبي: ${esc(o.vat_number||'—')} · شروط الدفع: ${esc(paymentTerms(o))}${o.notes?'<br>'+esc(o.notes):''}</div>`:''}
   ${(isOwner()||hasPerm('owners'))?`<div class="row" style="margin-top:6px"><button class="secondary" data-edit-owner="${o.id}">تعديل المورد</button></div>`:''}
   ${isOwner()&&acct?`<div class="muted">${t('account')}: ${esc(nameTitle(acct))} · ${esc(acct.national_id)}</div>`:''}
   ${eqs.map(e=>{const dup=DB.equipment.filter(x=>x.owner_id===o.id&&x.name===e.name).length;const cnt=logCountFor(e.id);const sites=[...new Set(logsInRange(periodRange()).filter(l=>l.equipment_id===e.id).map(l=>siteById(l.site_id)?.name||'—'))];return `<div>⚙ ${esc(e.name)}${repeatBadge(Math.max(dup,cnt))} <span class="chip ${eqOwnership(e)==='company'?'chip-approved':'chip-pending'}">${eqOwnership(e)==='company'?'ملك الشركة':'مستأجرة'}</span> <span class="chip">${{working:'تعمل',maintenance:'في الصيانة',stopped:'متوقفة بالموقع'}[e.equipment_status||'working']}</span><br><span class="muted">اللوحة/التسلسلي: ${esc(e.plate_serial||'—')} · العقد: ${{driver:'شامل السائق',driver:'شامل السائق',equipment_only:'معدة فقط'}[e.contract_type||'driver']} · العداد: ${money(e.current_meter||0)}</span>${canSeeMoney()?`<br>${money(e.unit_rate??e.daily_rate)} ${t('sar')} / ${{hour:'ساعة',day:'يوم',month:'شهر'}[e.billing_unit||'day']} · الإضافي تلقائي ${money(overtimeRateFor(e.daily_rate))} ${t('sar')}/ساعة (سعر اليوم ÷ 8)`:''}${sites.length?`<br><span class="muted">${t('site')}: ${esc(sites.join('، '))}</span>`:''}${(isOwner()||hasPerm('owners'))?`<div class="row" style="margin-top:6px"><button class="secondary" data-edit-eq="${e.id}">تعديل المعدة</button></div>`:''}</div>`;}).join('')||`<div class="muted">${t('noData')}</div>`}
   ${hasPerm('statement')?`<div class="row" style="margin-top:6px"><button class="secondary" data-statement-owner="${o.id}">🧾 ${t('statement')}</button></div>`:''}
   ${canSeeMoney()?`<div class="owner-total-box"><span>${t('ownerPeriodTotal')} — ${esc(totals[o.id]?.owner?.name||o.name)}</span><strong>${money(totals[o.id]?.total||0)} ${t('sar')}</strong><small>${money(totals[o.id]?.hours||0)} ${t('hours')} · ${money((totals[o.id]?.hours||0)/8)} ${t('days')}${totals[o.id]?.sites?.length?` · ${t('site')}: ${esc(totals[o.id].sites.join('، '))}`:''}</small></div>`:''}</div>`;
 }).join('')||`<div class="empty-state">${t('noData')}</div>`;
 $('newEqOwner').innerHTML=visibleOwners().map(o=>`<option value="${o.id}">${esc(o.name)}</option>`).join('');
 $('eqPresets').innerHTML=Object.keys(PRESETS).map(n=>`<option value="${esc(n)}">`).join('');
 $('addOwnerCard').style.display=(isOwner()||hasPerm('owners'))?'':'none';
 $('addEqCard').style.display=(isOwner()||hasPerm('owners'))?'':'none';
 document.querySelectorAll('[data-edit-owner]').forEach(b=>b.onclick=()=>{const o=ownerById(b.dataset.editOwner);editingOwnerId=o.id;$('newOwnerName').value=o.name;$('newOwnerSeparate').value=o.separate?'1':'0';$('newOwnerContact').value=o.contact_person||'';$('newOwnerPhone').value=o.phone||'';$('newOwnerVat').value=o.vat_number||'';$('newOwnerTerms').value=paymentTerms(o);$('newOwnerNotes').value=o.notes||'';$('addOwnerCard').scrollIntoView({behavior:'smooth'});});
 document.querySelectorAll('[data-edit-eq]').forEach(b=>b.onclick=()=>{const e=eqById(b.dataset.editEq);editingEqId=e.id;$('newEqOwner').value=e.owner_id;$('newEqName').value=e.name;$('newEqPlate').value=e.plate_serial||'';$('newEqOwnership').value=eqOwnership(e);$('newEqContract').value=e.contract_type||'driver';$('newEqBilling').value=e.billing_unit||'day';$('newEqRate').value=e.unit_rate??e.daily_rate;$('newEqOtRate').value=overtimeRateFor(e.daily_rate);$('newEqMonthlyHours').value=e.monthly_target_hours||260;$('newEqMeter').value=e.current_meter||0;$('newEqLastMaintenance').value=e.last_maintenance_meter||0;$('newEqStatus').value=e.equipment_status||'working';$('addEqCard').scrollIntoView({behavior:'smooth'});});
 document.querySelectorAll('[data-statement-owner]').forEach(b=>b.onclick=()=>{if(!isContractor())stmtOwnerId=b.dataset.statementOwner;renderStatement();showTab('statement');});
}
let lastLogEquipmentOwnerId='';
function logMaterialFields(e){const supplierFree=$('logMaterialSupplierName')?.value.trim()||'',supplierId=supplierFree?'':($('logMaterialSupplier')?.value||e?.owner_id||'');
 const transporterType=$('logMaterialTransporterType')?.value==='other'?'other':'equipment_owner';
 const transporterFree=$('logMaterialTransporterName')?.value.trim()||'',transporterId=transporterType==='other'&&!transporterFree?($('logMaterialTransporter')?.value||''):'';
 return{material_supplier_id:supplierId,material_supplier_name:supplierFree||ownerById(supplierId)?.name||'',material_transporter_type:transporterType,material_transporter_id:transporterId,material_transporter_name:transporterType==='other'?(transporterFree||ownerById(transporterId)?.name||''):''};}
function syncLogAuto(){const e=eqById($('logEquipment')?.value);
 const other=$('logMaterialTransporterType')?.value==='other';$('logMaterialTransporterWrap')?.classList.toggle('hidden',!other);$('logMaterialTransporterNameWrap')?.classList.toggle('hidden',!other);
 if(!e){if($('logAutoInfo'))$('logAutoInfo').textContent='اختر صاحب المعدة ثم المعدة. لو صاحب المعدة ما عندوش معدة مسجلة، ضيف له معدة الأول.';if($('logCalcPreview'))$('logCalcPreview').textContent='';return;}
 if($('logOwner')&&$('logOwner').value!==e.owner_id)$('logOwner').value=e.owner_id;
 if($('logMaterialSupplier')&&!$('logMaterialSupplierName').value.trim()&&(!$('logMaterialSupplier').value||$('logMaterialSupplier').value===lastLogEquipmentOwnerId))$('logMaterialSupplier').value=e.owner_id;
 lastLogEquipmentOwnerId=e.owner_id;
 $('logAutoInfo').textContent=`صاحب المعدة: ${ownerById(e.owner_id)?.name||'—'} · الملكية: ${eqOwnership(e)==='company'?'ملك الشركة':'مستأجرة'} · العداد الحالي ${money(e.current_meter||0)}`;
 if(!$('logMeterStart').value)$('logMeterStart').value=e.current_meter||'';
 const l={calc_mode:'spec',equipment_id:e.id,hours:Number($('logHours').value||0),regular_hours:Number($('logHours').value||0),overtime_hours:Number($('logOvertime').value||0),downtime_hours:Number($('logDowntime').value||0),idle_hours:Number($('logIdle').value||0),gravel_trips:Number($('logGravelTrips').value||0),gravel_trip_price:canSeeMoney()?Number($('logGravelPrice').value||gravelTripPriceDefault):gravelTripPriceDefault,gravel_material_price:canSeeMoney()?Number($('logGravelMaterialPrice').value||0):0,soil_trips:Number($('logSoilTrips').value||0),soil_trip_price:canSeeMoney()?Number($('logSoilPrice').value||soilTripPriceDefault):soilTripPriceDefault,soil_material_price:canSeeMoney()?Number($('logSoilMaterialPrice').value||0):0,...logMaterialFields(e),billing_unit:e.billing_unit||'day',unit_rate:e.unit_rate??e.daily_rate,overtime_rate:overtimeRateFor(e.daily_rate),ownership_type:eqOwnership(e),daily_rate:e.daily_rate};
 document.querySelectorAll('.trip-price').forEach(x=>x.classList.toggle('hidden',!canSeeMoney()));const c=logCalc(l,e);if($('logOvertimeRate'))$('logOvertimeRate').value=canSeeMoney()?c.overtimeRate:'';$('logCalcPreview').textContent=canSeeMoney()?`قيمة اليومية ${money(c.gross)} ر.س · الإضافي ${money(c.overtime)} ساعة × ${money(c.overtimeRate)} ر.س (سعر اليوم ${money(c.overtimeRate*8)} ÷ 8) = ${money(c.overtimeAmount)} ر.س · ردود بحص ${money(c.gravelTrips)} × ${money(c.gravelPrice)} (مادة ${money(c.gravelMaterialPrice)} + نقل ${money(c.gravelTransportPrice)}) · ردود تراب ${money(c.soilTrips)} × ${money(c.soilPrice)} (مادة ${money(c.soilMaterialPrice)} + نقل ${money(c.soilTransportPrice)}) · ${materialInfoText(l,e,true)} · المستحق لصاحب المعدة ${money(c.net)} ر.س`:'الساعات وعدد الردود ومورد المواد والناقل فقط؛ الأسعار مخفية عن هذا الحساب.';}
function renderLogs(){
 $('logFormCard').style.display=(isOwner()||isContractor()||(me.role==='supervisor'&&hasPerm('logs')))?'':'none';
 const keepEq=$('logEquipment').value,keepSite=$('logSite').value,keepOwner=$('logOwner')?.value||'';
 const ownersForLog=visibleOwners();
 let selectedOwnerId=ownersForLog.some(o=>o.id===keepOwner)?keepOwner:'';
 const keepEquipment=eqById(keepEq);if(keepEquipment&&ownersForLog.some(o=>o.id===keepEquipment.owner_id))selectedOwnerId=keepEquipment.owner_id;
 if(!selectedOwnerId)selectedOwnerId=(ownersForLog.find(o=>DB.equipment.some(e=>e.owner_id===o.id))||ownersForLog[0])?.id||'';
 if($('logOwner')){$('logOwner').innerHTML=ownersForLog.map(o=>{const n=DB.equipment.filter(e=>e.owner_id===o.id).length;return `<option value="${o.id}">${esc(o.name)}${n?'':' — لا توجد معدات مسجلة'}</option>`;}).join('');$('logOwner').value=selectedOwnerId;}
 const ownerEquipment=visibleEquipment().filter(e=>e.owner_id===selectedOwnerId);
 $('logEquipment').innerHTML=ownerEquipment.length?ownerEquipment.map(e=>`<option value="${e.id}">${esc(e.name)} — ${esc(ownerById(e.owner_id)?.name||'')}${(e.equipment_status||'working')!=='working'?' — '+({maintenance:'في الصيانة',stopped:'متوقفة بالموقع'}[e.equipment_status]||e.equipment_status):''}</option>`).join(''):`<option value="">لا توجد معدات مسجلة عند ${esc(ownerById(selectedOwnerId)?.name||'صاحب المعدة ده')}</option>`;
 if($('logNoEquipment')){$('logNoEquipment').textContent=ownerEquipment.length?'':`لا توجد معدات مسجلة عند ${ownerById(selectedOwnerId)?.name||'صاحب المعدة ده'}؛ ضيف له معدة الأول عشان تسجل يومية.`;$('logNoEquipment').classList.toggle('hidden',!!ownerEquipment.length);}
 if($('logAddEquipmentBtn'))$('logAddEquipmentBtn').classList.toggle('hidden',!!ownerEquipment.length||!(isOwner()||hasPerm('owners')));
 const keepSupplier=$('logMaterialSupplier')?.value||'',keepTransporter=$('logMaterialTransporter')?.value||'';
 if($('logMaterialSupplier')){$('logMaterialSupplier').innerHTML='<option value="">اختر مورد المواد</option>'+ownersForLog.map(o=>`<option value="${o.id}">${esc(o.name)}</option>`).join('');$('logMaterialSupplier').value=ownersForLog.some(o=>o.id===keepSupplier)?keepSupplier:selectedOwnerId;}
 if($('logMaterialTransporter')){$('logMaterialTransporter').innerHTML='<option value="">اختر الناقل</option>'+ownersForLog.map(o=>`<option value="${o.id}">${esc(o.name)}</option>`).join('');$('logMaterialTransporter').value=ownersForLog.some(o=>o.id===keepTransporter)?keepTransporter:'';}
 const sites=(me.role==='supervisor'?DB.sites.filter(s=>mySiteIds().includes(s.id)):DB.sites).filter(s=>(s.status||'نشط')==='نشط'||s.id===DB.logs.find(l=>l.id===editingLogId)?.site_id);
 $('logSite').innerHTML=sites.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('');
 if(keepEq&&[...$('logEquipment').options].some(o=>o.value===keepEq))$('logEquipment').value=keepEq;
 if(keepSite&&[...$('logSite').options].some(o=>o.value===keepSite))$('logSite').value=keepSite;
 if(!$('logDate').value)$('logDate').value=iso(new Date());if(!editingLogId&&!$('logHours').value)$('logHours').value=8;if(!$('logGravelPrice').value)$('logGravelPrice').value=gravelTripPriceDefault;if(!$('logSoilPrice').value)$('logSoilPrice').value=soilTripPriceDefault;syncLateReason();syncLogAuto();
 $('hourCaps').innerHTML=[2,4,6,8,10,12].map(h=>`<button type="button" class="${Number($('logHours').value)===h?'picked':''}" data-h="${h}">${h===4?t('halfDay'):h===8?t('fullDay'):h+' '+t('hours')}</button>`).join('');
 document.querySelectorAll('#hourCaps button').forEach(b=>b.onclick=()=>{$('logHours').value=b.dataset.h;document.querySelectorAll('#hourCaps button').forEach(x=>x.classList.toggle('picked',x===b));});
 let logs=[...visibleLogs()];
 if(isContractor()){const r=contractorWeekRange();const myEqIds=new Set(DB.equipment.filter(e=>e.owner_id===me.owner_id).map(e=>e.id));logs=logs.filter(l=>myEqIds.has(l.equipment_id)&&l.work_date>=r.from&&l.work_date<=r.to);}
 const keepF={site:$('logFilterSite').value,owner:$('logFilterOwner').value};
 const filterSites=me.role==='supervisor'?DB.sites.filter(x=>mySiteIds().includes(x.id)):DB.sites;
 $('logFilterSite').innerHTML='<option value="">كل المشاريع</option>'+filterSites.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');
 $('logFilterOwner').innerHTML='<option value="">كل أصحاب المعدات</option>'+visibleOwners().map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');
 $('logFilterSite').value=keepF.site;$('logFilterOwner').value=keepF.owner;
 const q=($('logSearch').value||'').trim(),fSite=$('logFilterSite').value,fOwner=$('logFilterOwner').value,fStatus=$('logFilterStatus').value,fFrom=$('logFilterFrom').value,fTo=$('logFilterTo').value;
 logs=logs.filter(l=>{const e=eqById(l.equipment_id);const hay=[e?.name,ownerById(e?.owner_id)?.name,siteById(l.site_id)?.name,l.driver_name,l.material_supplier_name,materialSupplier(l,e).name,l.material_transporter_name,materialTransporter(l,e).name,l.notes,l.work_date].join(' ');
  return(!q||hay.includes(q))&&(!fSite||l.site_id===fSite)&&(!fOwner||e?.owner_id===fOwner)&&(!fStatus||l.approval_status===fStatus)&&(!fFrom||l.work_date>=fFrom)&&(!fTo||l.work_date<=fTo);});
 logs.sort((a,b)=>(siteById(a.site_id)?.name||'').localeCompare(siteById(b.site_id)?.name||'')||b.work_date.localeCompare(a.work_date)||(ownerById(eqById(a.equipment_id)?.owner_id)?.name||'').localeCompare(ownerById(eqById(b.equipment_id)?.owner_id)?.name||''));
 const approved=logs.filter(l=>l.approval_status==='approved');
 $('logsSummary').textContent=`${logs.length} يومية · ${approved.length} معتمدة · ردود بحص ${money(logs.reduce((x,l)=>x+Number(l.gravel_trips||0),0))} · ردود تراب ${money(logs.reduce((x,l)=>x+Number(l.soil_trips||0),0))}`+(canSeeMoney()?` · قيمة المادة ${money(approved.reduce((x,l)=>x+logCalc(l).materialAmount,0))} ${t('sar')} · قيمة النقل ${money(approved.reduce((x,l)=>x+logCalc(l).transportAmount,0))} ${t('sar')} · إجمالي المعتمد لصاحب المعدة ${money(approved.reduce((x,l)=>x+logCalc(l).net,0))} ${t('sar')}`:'');
 const logCard=l=>{const e=eqById(l.equipment_id);return `<div class="log-entry"><strong>${esc(e?.name||'')}</strong>${e?repeatBadge(logCountFor(e.id)):''} ${chip(l.approval_status)}<br>
 ${l.hours} ${t('hours')} (${money(l.hours/8)} ${t('days')}) · ${t('idleHours')}: ${l.idle_hours||0} · إضافي: ${money(l.overtime_hours||0)} · أعطال: ${money(l.downtime_hours??l.idle_hours??0)}<br>
 ${t('meter')}: ${l.meter_start??'—'} ← ${l.meter_end??'—'} · ${statusName(l.status)}${l.driver_name?` · السائق: ${esc(l.driver_name)}`:''}<br>ردود بحص: ${money(l.gravel_trips||0)} · ردود تراب: ${money(l.soil_trips||0)}${(Number(l.gravel_trips||0)||Number(l.soil_trips||0))?`<br>${esc(materialInfoText(l,e,canSeeMoney()))}`:''}${l.gps_location?` · GPS ${esc(l.gps_location)}`:''}${canSeeMoney()?`<br>قيمة اليومية ${money(logCalc(l,e).gross)} · الردود شاملة ${money(logCalc(l,e).tripAmount)} · <strong>المستحق لصاحب المعدة ${money(logCalc(l,e).net)} ${t('sar')}</strong>`:''}${l.rejection_reason?`<br>سبب الرفض: ${esc(l.rejection_reason)}`:''}${l.attachment_photo?`<br><img class="thumb" src="${l.attachment_photo}" alt="كرت التشغيل">`:''}
 <br><span class="muted">${t('registeredBy')}: ${esc(nameTitle(userById(l.created_by)))}</span>${lateInfo(l)}${dualInfo(l)}${pendingEditInfo(l)}${l.notes?`<br><span class="muted">${esc(l.notes)}</span>`:''}
 ${(canEditLog(l)||isOwner())?`<div class="row" style="margin-top:6px">${canEditLog(l)?`<button data-edit-log="${l.id}">${t('edit')}</button>`:''}${isOwner()?`<button class="danger" data-del-log="${l.id}">${t('delete')}</button>`:''}</div>`:''}</div>`;};
 const bySite={};logs.forEach(l=>{(bySite[l.site_id]??=[]).push(l);});
 $('logsList').innerHTML=Object.entries(bySite).map(([siteId,siteLogs])=>{
  const byDate={};siteLogs.forEach(l=>{(byDate[l.work_date]??=[]).push(l);});
  return `<div class="log-group"><h3>📍 ${esc(siteById(siteId)?.name||'—')} <span class="chip">${siteLogs.length} يومية</span></h3>`+
   Object.entries(byDate).sort((a,b)=>b[0].localeCompare(a[0])).map(([date,dateLogs])=>{
    const byOwner={};dateLogs.forEach(l=>{const oid=eqById(l.equipment_id)?.owner_id||'—';(byOwner[oid]??=[]).push(l);});
    return `<div class="log-date"><strong>${date}</strong> <span class="muted">${dateLogs.length} يومية</span>`+
     Object.entries(byOwner).map(([oid,ownerLogs])=>`<div class="log-owner"><strong>${esc(ownerById(oid)?.name||'—')}</strong> <span class="muted">${ownerLogs.length} يومية${canSeeMoney()?' · المعتمد '+money(ownerLogs.filter(l=>l.approval_status==='approved').reduce((x,l)=>x+logCalc(l).net,0))+' '+t('sar'):''}</span>${ownerLogs.map(logCard).join('')}</div>`).join('')+'</div>';
   }).join('')+'</div>';
 }).join('')||`<div class="empty-state">${t('noData')}</div>`;
 document.querySelectorAll('#logsList [data-edit-log]').forEach(b=>b.onclick=()=>startEditLog(b.dataset.editLog));
 document.querySelectorAll('#logsList [data-del-log]').forEach(b=>b.onclick=async()=>{
  const id=b.dataset.delLog;
  if(!await confirmInApp(t('confirmDelete')))return;
  DB.logs=DB.logs.filter(x=>x.id!==id);audit('حذف يومية معدة');renderAll();
  const ok=await saveNow();
  if(ok&&DB.logs.some(x=>x.id===id))alert('اليومية لسه موجودة على الخادم، الحذف ما اتنفذش. جرّب تاني.');
 });
}
function reportHTML(){
 const d=reportData(), r=periodRange(), a=r.from, b=r.to;
 const head=`<tr><th>${t('equipment')}</th><th>${t('site')}</th><th>${t('workHours')}</th><th>${t('days')}</th><th>${t('idleHours')}</th><th>ردود بحص</th><th>ردود تراب</th><th>الردود: مادة / نقل</th><th>${t('rate')}</th><th>المستحق لصاحب المعدة (${t('sar')})</th></tr>`;
 const accountText=x=>[...x.materialAccounts.map(a=>'مورد: '+a.name),...x.transportAccounts.map(a=>'نقل: '+(a.type==='equipment_owner'?'صاحب المعدات ('+a.name+')':'غيره ('+a.name+')'))].join(' · ');
 const group=g=>`<tr class="owner"><td colspan="10">${esc(g.owner.name)} — شروط الدفع: ${esc(paymentTerms(g.owner))}</td></tr>`+
  g.eqs.map(x=>`<tr><td>${esc(x.eq.name)}${repeatBadge(x.logs)}</td><td>${esc(x.sites.join('، '))}</td><td>${money(x.hours)}</td><td>${money(x.days)}</td><td>${money(x.idle)}</td><td>${money(x.gravel)}</td><td>${money(x.soil)}</td><td>${money(x.materialAmount)} / ${money(x.transportAmount)}${accountText(x)?`<br><small>${esc(accountText(x))}</small>`:''}</td><td>${money(effectiveRates({},x.eq).daily)}</td><td>${money(x.amount)}</td></tr>`).join('')+
  `<tr class="subtotal"><td>${t('ownerTotal')} ${esc(g.owner.name)}</td><td>${esc(g.sites.join('، '))}</td><td>${money(g.hours)}</td><td>${money(g.hours/8)}</td><td>${money(g.idle)}</td><td>${money(g.gravel)}</td><td>${money(g.soil)}</td><td>${money(g.materialAmount)} / ${money(g.transportAmount)}</td><td></td><td>${money(g.total)}</td></tr>`;
 const materialAccount=d.materialAccounts.length?`<div class="section-head">حساب المواد حسب المورد</div><div class="table-wrap"><table class="report"><tr><th>مورد المواد</th><th>شروط الدفع</th><th>ردود بحص</th><th>ردود تراب</th><th>عدد اليوميات</th><th>قيمة المادة (${t('sar')})</th></tr>${d.materialAccounts.map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.payment_terms)}</td><td>${money(x.gravel)}</td><td>${money(x.soil)}</td><td>${money(x.logs)}</td><td>${money(x.materialAmount)}</td></tr>`).join('')}<tr class="subtotal"><td>إجمالي المواد</td><td></td><td>${money(d.materialAccounts.reduce((a,x)=>a+x.gravel,0))}</td><td>${money(d.materialAccounts.reduce((a,x)=>a+x.soil,0))}</td><td>${money(d.materialAccounts.reduce((a,x)=>a+x.logs,0))}</td><td>${money(d.materialAccounts.reduce((a,x)=>a+x.materialAmount,0))}</td></tr></table></div>`:'';
 const transportAccount=d.transportAccounts.length?`<div class="section-head">حساب النقل حسب الناقل</div><div class="table-wrap"><table class="report"><tr><th>الناقل</th><th>شروط الدفع</th><th>ردود بحص</th><th>ردود تراب</th><th>عدد اليوميات</th><th>قيمة النقل (${t('sar')})</th></tr>${d.transportAccounts.map(x=>`<tr><td>${esc(x.type==='equipment_owner'?'صاحب المعدات — '+x.name:'غيره — '+x.name)}</td><td>${esc(x.payment_terms)}</td><td>${money(x.gravel)}</td><td>${money(x.soil)}</td><td>${money(x.logs)}</td><td>${money(x.transportAmount)}</td></tr>`).join('')}<tr class="subtotal"><td>إجمالي النقل</td><td></td><td>${money(d.transportAccounts.reduce((a,x)=>a+x.gravel,0))}</td><td>${money(d.transportAccounts.reduce((a,x)=>a+x.soil,0))}</td><td>${money(d.transportAccounts.reduce((a,x)=>a+x.logs,0))}</td><td>${money(d.transportAccounts.reduce((a,x)=>a+x.transportAmount,0))}</td></tr></table></div>`:'';

 const section=(title,groups,total)=>groups.length?`<div class="section-head">${title}</div><div class="table-wrap"><table class="report">${head}${groups.map(group).join('')}
 <tr class="section-total"><td>${t('sectionTotal')}</td><td colspan="8"></td><td>${money(total)}</td></tr></table></div>`:'';
 return `<div class="report-title">${companyLogo?`<img class="report-logo" src="${companyLogo}" alt="">`:''}<b>${t('company')}</b><span>${t('weeklyReport')} — ${esc(periodLabel())}${reportProjectId?' — مشروع: '+esc(selectedReportSiteText(d)):''}</span></div>
 ${d.groups.length?`<div class="owners-totals">${d.groups.map(g=>`<div class="owner-total-box"><span>${t('ownerTotal')} — ${esc(g.owner.name)}</span><strong>${money(g.total)} ${t('sar')}</strong><small>${t('site')}: ${esc(g.sites.join('، '))} · شروط الدفع: ${esc(paymentTerms(g.owner))} · مادة ${money(g.materialAmount)} · نقل ${money(g.transportAmount)}</small></div>`).join('')}</div>`:''}
 ${section(t('mainSection'),d.main,d.mainTotal)}${section(t('separateSection'),d.sep,d.sepTotal)}${materialAccount}${transportAccount}${weeklyEntriesHTML(r)}
 ${d.groups.length?'':`<div class="empty-state">${t('noData')}</div>`}
 <div class="grand-total"><small>${t('grand')} شامل أصحاب المعدات ${money(d.ownersTotal)} + مواد موردين آخرين ${money(d.externalMaterialAmount)} + نقل آخرين ${money(d.externalTransportAmount)}</small>${money(d.grand)} ${t('sar')}</div>
 <div class="signatures"><div>${t('prepared')}<span></span></div><div>${t('approvedBy')}<span></span></div></div>`;
}
function renderReport(){
 document.querySelectorAll('#periodCaps button').forEach(b=>b.classList.toggle('picked',b.dataset.period===reportType));
 $('customRange').classList.toggle('hidden',reportType!=='custom');
 if(document.activeElement!==$('reportFrom'))$('reportFrom').value=customFrom;
 if(document.activeElement!==$('reportTo'))$('reportTo').value=customTo;
 $('periodLine').textContent=periodLabel()+(reportProjectId?' · مشروع: '+selectedReportSiteText(reportData()):' · كل المشاريع');
 const rp=$('reportProject');if(rp){rp.innerHTML='<option value="">كل المشاريع</option>'+DB.sites.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');rp.value=reportProjectId;}
 $('reportArea').innerHTML=reportHTML();renderProjectCost();if(canWeeklyReports()&&reportType==='week')saveWeeklyReportSnapshot('auto');
}
function projectCostData(){
 const pid=$('pcProject')?.value||'',own=$('pcOwnership')?.value||'',from=$('pcFrom')?.value||periodRange().from,to=$('pcTo')?.value||periodRange().to;
 return DB.sites.filter(site=>!pid||site.id===pid).map(site=>{
  const logs=visibleLogs().filter(l=>l.site_id===site.id&&l.approval_status==='approved'&&l.work_date>=from&&l.work_date<=to&&(!own||eqOwnership(eqById(l.equipment_id))===own));
  const sum=f=>logs.reduce((s,l)=>s+f(l),0);
  return{site,logsCount:logs.length,hours:sum(l=>Number(l.hours||0)+Number(l.overtime_hours||0)),company:sum(l=>eqOwnership(eqById(l.equipment_id))==='company'?logCalc(l).totalCost:0),rented:sum(l=>eqOwnership(eqById(l.equipment_id))==='rented'?logCalc(l).totalCost:0),total:sum(l=>logCalc(l).totalCost)};});
}
function renderProjectCost(){
 if(!$('projectCostArea'))return;
 const keep=$('pcProject').value;$('pcProject').innerHTML='<option value="">كل المشاريع</option>'+DB.sites.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');$('pcProject').value=keep;
 if(!$('pcFrom').value)$('pcFrom').value=periodRange().from;if(!$('pcTo').value)$('pcTo').value=periodRange().to;
 const rows=projectCostData();
 $('projectCostArea').innerHTML=`<div class="report-title">${companyLogo?`<img class="report-logo" src="${companyLogo}" alt="">`:''}<b>${t('company')}</b><span>تقرير تكلفة المشاريع — ${$('pcFrom').value} ← ${$('pcTo').value}</span></div><div class="table-wrap"><table class="report"><tr><th>المشروع</th><th>الساعات</th><th>ملك الشركة</th><th>مستأجرة</th><th>الإجمالي ر.س</th></tr>${rows.map(x=>`<tr><td>${esc(siteCountText({id:x.site.id,name:x.site.name,count:x.logsCount}))}</td><td>${money(x.hours)}</td><td>${money(x.company)}</td><td>${money(x.rented)}</td><td>${money(x.total)}</td></tr>`).join('')}<tr class="subtotal"><td>الإجمالي</td><td>${money(rows.reduce((s,x)=>s+x.hours,0))}</td><td>${money(rows.reduce((s,x)=>s+x.company,0))}</td><td>${money(rows.reduce((s,x)=>s+x.rented,0))}</td><td>${money(rows.reduce((s,x)=>s+x.total,0))}</td></tr></table></div><div class="signatures"><div>${t('prepared')}<span></span></div><div>${t('approvedBy')}<span></span></div></div>`;
}

// ===== كشف حساب أصحاب المعدات =====
function statementRange(){
 if(stmtType==='day'){const d=iso(stmtAnchor);return {from:d,to:d};}
 if(stmtType==='month'){const f=new Date(stmtAnchor.getFullYear(),stmtAnchor.getMonth(),1);const l=new Date(stmtAnchor.getFullYear(),stmtAnchor.getMonth()+1,0);return {from:iso(f),to:iso(l)};}
 if(stmtType==='custom'){let a=stmtCustomFrom||iso(new Date()),b=stmtCustomTo||a;if(a>b)[a,b]=[b,a];return {from:a,to:b};}
 const st=satOf(stmtAnchor);return {from:iso(st),to:iso(addDays(st,6))};
}
function statementLabel(){const r=statementRange();const name=t(stmtType==='day'?'periodDay':stmtType==='month'?'periodMonth':stmtType==='custom'?'periodCustom':'periodWeek');return name+' — '+r.from+(r.from===r.to?'':' ← '+r.to);}
function statementOwner(){
 // العزل: المقاول مجبر على صاحب معداته هو مهما كانت القيمة المختارة.
 if(isContractor())return ownerById(me.owner_id)||null;
 return visibleOwners().find(o=>o.id===stmtOwnerId)||visibleOwners()[0]||null;
}
function statementData(ownerId){
 if(!me||!hasPerm('statement')||!canSeeMoney())return {owner:null,rows:[],total:0,vat:0,totalWithVat:0,gross:0,tripAmount:0,materialAmount:0,transportAmount:0,materialCredit:0,transportCredit:0,materialAccounts:[],transportAccounts:[],gravel:0,soil:0,hours:0,days:0,range:statementRange()};
 const owner=isContractor()?statementOwner():(visibleOwners().find(o=>o.id===ownerId)||statementOwner());
 if(!owner)return {owner:null,rows:[],total:0,vat:0,totalWithVat:0,gross:0,tripAmount:0,materialAmount:0,transportAmount:0,materialCredit:0,transportCredit:0,materialAccounts:[],transportAccounts:[],gravel:0,soil:0,hours:0,days:0,range:statementRange()};
 const r=statementRange();
 const ownerIds=mergedOwnerIds(owner);
 const eqs=DB.equipment.filter(e=>ownerIds.includes(e.owner_id));
 const eqIds=new Set(eqs.map(e=>e.id));
 const logs=DB.logs.filter(l=>eqIds.has(l.equipment_id)&&l.approval_status==='approved'&&l.work_date>=r.from&&l.work_date<=r.to&&(!stmtProjectId||l.site_id===stmtProjectId))
   .sort((a,b)=>a.work_date.localeCompare(b.work_date)||String(eqById(a.equipment_id)?.name||'').localeCompare(String(eqById(b.equipment_id)?.name||'')));
 const countByEq={},dupByName={};
 logs.forEach(l=>countByEq[l.equipment_id]=(countByEq[l.equipment_id]||0)+1);
 eqs.forEach(e=>dupByName[e.name]=(dupByName[e.name]||0)+1);
 const rows=logs.map(l=>{const e=eqById(l.equipment_id);const hours=Number(l.hours||0);const c=logCalc(l,e);
   return {date:l.work_date,equipment:e?.name||l.equipment_name||'',count:Math.max(countByEq[l.equipment_id]||1,dupByName[e?.name]||1),site:siteById(l.site_id)?.name||'—',hours,days:hours/8,overtime:c.overtime,overtimeRate:c.overtimeRate,overtimeAmount:c.overtimeAmount,downtime:c.downtime,gravel:c.gravelTrips,soil:c.soilTrips,rate:c.rate,gross:c.gross,tripAmount:c.tripAmount,materialAmount:c.materialAmount,transportAmount:c.transportAmount,ownerTripAmount:c.ownerTripAmount,supplier:c.supplier,transporter:c.transporter,amount:c.net};});
 const allApproved=DB.logs.filter(l=>l.approval_status==='approved'&&l.work_date>=r.from&&l.work_date<=r.to&&(!stmtProjectId||l.site_id===stmtProjectId));
 const isOwnerParty=(id,name)=>ownerIds.includes(id)||sameOwnerGroup(name,owner);
 const materialLogs=allApproved.filter(l=>{const c=logCalc(l);return (c.gravelTrips||c.soilTrips)&&isOwnerParty(c.supplier.id,c.supplier.name);});
 const transportLogs=allApproved.filter(l=>{const c=logCalc(l);return (c.gravelTrips||c.soilTrips)&&isOwnerParty(c.transporter.id,c.transporter.name);});
 const materialCredit=materialLogs.filter(l=>!ownerIds.includes(eqById(l.equipment_id)?.owner_id||l.equipment_owner_id)).reduce((sum,l)=>sum+logCalc(l).materialAmount,0);
 const transportCredit=transportLogs.filter(l=>!ownerIds.includes(eqById(l.equipment_id)?.owner_id||l.equipment_owner_id)).reduce((sum,l)=>sum+logCalc(l).transportAmount,0);
 const hours=rows.reduce((sum,x)=>sum+x.hours,0),equipmentTotal=rows.reduce((sum,x)=>sum+x.amount,0),total=equipmentTotal+materialCredit+transportCredit;
 return {owner:{...owner,name:mergedOwnerName(owner)},ownerIds,rows,equipmentTotal,materialCredit,transportCredit,total,vat:0,totalWithVat:total,gross:rows.reduce((sum,x)=>sum+x.gross,0),tripAmount:rows.reduce((sum,x)=>sum+x.tripAmount,0),materialAmount:rows.reduce((sum,x)=>sum+x.materialAmount,0),transportAmount:rows.reduce((sum,x)=>sum+x.transportAmount,0),materialAccounts:materialAccountRows(materialLogs).materialAccounts,transportAccounts:materialAccountRows(transportLogs).transportAccounts,gravel:rows.reduce((sum,x)=>sum+x.gravel,0),soil:rows.reduce((sum,x)=>sum+x.soil,0),hours,days:hours/8,range:r,projectId:stmtProjectId};
}
function statementHTML(){
 const d=statementData();
 const head=`<tr><th>${t('date')}</th><th>${t('equipment')}</th><th>${t('site')}</th><th>أساسي</th><th>إضافي</th><th>أعطال</th><th>ردود بحص</th><th>ردود تراب</th><th>قيمة اليومية</th><th>الردود: مادة / نقل</th><th>الصافي</th></tr>`;
 const body=d.rows.map(x=>`<tr><td>${x.date}</td><td>${esc(x.equipment)}${repeatBadge(x.count)}</td><td>${esc(x.site)}${(x.gravel||x.soil)?`<br><small>مورد المواد: ${esc(x.supplier.name)} · النقل: ${esc(x.transporter.type==='equipment_owner'?'صاحب المعدات ('+x.transporter.name+')':'غيره ('+x.transporter.name+')')}</small>`:''}</td><td>${money(x.hours)}</td><td>${money(x.overtime)}${x.overtime?`<br><small>× ${money(x.overtimeRate)} = ${money(x.overtimeAmount)}</small>`:''}</td><td>${money(x.downtime)}</td><td>${money(x.gravel)}</td><td>${money(x.soil)}</td><td>${money(x.gross)}</td><td>${money(x.materialAmount)} / ${money(x.transportAmount)}</td><td>${money(x.amount)}</td></tr>`).join('');
 const materialAccount=d.materialAccounts.length?`<div class="section-head">حساب المواد باسم المورد — ${esc(d.owner?.name||'')}</div><div class="table-wrap"><table class="report"><tr><th>مورد المواد</th><th>شروط الدفع</th><th>ردود بحص</th><th>ردود تراب</th><th>عدد اليوميات</th><th>قيمة المادة</th></tr>${d.materialAccounts.map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.payment_terms)}</td><td>${money(x.gravel)}</td><td>${money(x.soil)}</td><td>${money(x.logs)}</td><td>${money(x.materialAmount)}</td></tr>`).join('')}</table></div>`:'';
 const transportAccount=d.transportAccounts.length?`<div class="section-head">حساب النقل — ${esc(d.owner?.name||'')}</div><div class="table-wrap"><table class="report"><tr><th>الناقل</th><th>شروط الدفع</th><th>ردود بحص</th><th>ردود تراب</th><th>عدد اليوميات</th><th>قيمة النقل</th></tr>${d.transportAccounts.map(x=>`<tr><td>${esc(x.type==='equipment_owner'?'صاحب المعدات — '+x.name:'غيره — '+x.name)}</td><td>${esc(x.payment_terms)}</td><td>${money(x.gravel)}</td><td>${money(x.soil)}</td><td>${money(x.logs)}</td><td>${money(x.transportAmount)}</td></tr>`).join('')}</table></div>`:'';

 return `<div class="report-title">${companyLogo?`<img class="report-logo" src="${companyLogo}" alt="">`:''}<b>${t('company')}</b><span>${t('statement')} — ${esc(d.owner?.name||'')} — شروط الدفع: ${esc(paymentTerms(d.owner))} — ${esc(statementLabel())}${stmtProjectId?' — مشروع: '+esc(siteById(stmtProjectId)?.name||''):''}</span></div>
 ${d.rows.length?`<div class="table-wrap"><table class="report">${head}${body}
 <tr class="subtotal"><td colspan="3">إجمالي معدات ${esc(d.owner.name)}</td><td>${money(d.hours)}</td><td>${money(d.rows.reduce((s,x)=>s+x.overtime,0))}</td><td>${money(d.rows.reduce((s,x)=>s+x.downtime,0))}</td><td>${money(d.gravel)}</td><td>${money(d.soil)}</td><td>${money(d.gross)}</td><td>${money(d.materialAmount)} / ${money(d.transportAmount)}</td><td>${money(d.equipmentTotal)}</td></tr></table></div>`
 :`<div class="empty-state">${t('noStatement')}</div>`}${materialAccount}${transportAccount}${d.owner?weeklyEntriesHTML(d.range,d.owner.id,false):''}
 <div class="grand-total"><small>معدات ${money(d.equipmentTotal)} + مواد وردها لمعدات أخرى ${money(d.materialCredit)} + نقل لمعدات أخرى ${money(d.transportCredit)} = الصافي ${money(d.total)}</small>الإجمالي ${money(d.total)} ${t('sar')}</div>
 <div class="signatures"><div>${t('prepared')}<span></span></div><div>${t('approvedBy')}<span></span></div></div>`;
}
function renderStatement(){
 const sel=$('stmtOwner');if(!sel)return;
 const owners=visibleOwners();
 if(isContractor())stmtOwnerId=me.owner_id;
 else if(!owners.some(o=>o.id===stmtOwnerId))stmtOwnerId=owners[0]?.id||'';
 sel.innerHTML=owners.map(o=>`<option value="${o.id}">${esc(o.name)}</option>`).join('');
 sel.value=stmtOwnerId;sel.disabled=isContractor();
 $('stmtOwnerWrap').style.display=isContractor()?'none':'';
 document.querySelectorAll('#stmtPeriodCaps button').forEach(b=>b.classList.toggle('picked',b.dataset.speriod===stmtType));
 $('stmtCustomRange').classList.toggle('hidden',stmtType!=='custom');
 if(document.activeElement!==$('stmtFrom'))$('stmtFrom').value=stmtCustomFrom;
 if(document.activeElement!==$('stmtTo'))$('stmtTo').value=stmtCustomTo;
 $('stmtPeriodLine').textContent=statementLabel()+(stmtProjectId?' · مشروع: '+(siteById(stmtProjectId)?.name||''):' · كل المشاريع');
 const sp=$('stmtProject');if(sp){sp.innerHTML='<option value="">كل المشاريع</option>'+DB.sites.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');sp.value=stmtProjectId;}
 $('stmtArea').innerHTML=statementHTML();
}
function statementExcelRows(){
 const d=statementData();
 const rows=[
  ...(companyLogo?[{style:'logo',merge:true,text:''},{style:'logo',merge:true,text:''},{style:'logo',merge:true,text:''}]:[]),
  {style:'title',merge:true,text:t('company')},
  {style:'sub',merge:true,text:`${t('statement')} — ${d.owner?.name||''} — شروط الدفع: ${paymentTerms(d.owner)} — ${statementLabel()}`},
  {style:'header',cells:[t('date'),t('equipment'),t('site'),'أساسي','إضافي','أعطال','ردود بحص','ردود تراب','قيمة اليومية','الردود: مادة / نقل','الصافي']}];
 d.rows.forEach(x=>rows.push({style:'data',cells:[x.date,x.equipment+(x.count>1?' ×'+x.count:''),x.site+((x.gravel||x.soil)?' · مورد المواد: '+x.supplier.name+' · النقل: '+(x.transporter.type==='equipment_owner'?'صاحب المعدات ('+x.transporter.name+')':'غيره ('+x.transporter.name+')'):''),x.hours,x.overtime,x.downtime,x.gravel,x.soil,Number(x.gross.toFixed(2)),Number(x.materialAmount.toFixed(2))+' / '+Number(x.transportAmount.toFixed(2)),Number(x.amount.toFixed(2))]}));
 rows.push({style:'subtotal',cells:['إجمالي المعدات',d.owner?.name||'','',d.hours,'','',d.gravel,d.soil,Number(d.gross.toFixed(2)),Number(d.materialAmount.toFixed(2))+' / '+Number(d.transportAmount.toFixed(2)),Number(d.equipmentTotal.toFixed(2))]});
 d.materialAccounts.forEach(x=>rows.push({style:'data',cells:['حساب المواد حسب المورد',x.name+' — شروط الدفع: '+x.payment_terms,'','','','',x.gravel,x.soil,'',Number(x.materialAmount.toFixed(2)),'']}));
 d.transportAccounts.forEach(x=>rows.push({style:'data',cells:['حساب النقل حسب الناقل',(x.type==='equipment_owner'?'صاحب المعدات — ':'غيره — ')+x.name+' — شروط الدفع: '+x.payment_terms,'','','','',x.gravel,x.soil,'',Number(x.transportAmount.toFixed(2)),'']}));
 rows.push({style:'data',cells:['مواد وردها لمعدات أخرى',d.owner?.name||'','','','','','','','',Number(d.materialCredit.toFixed(2)) ]});
 rows.push({style:'data',cells:['نقل لمعدات أخرى',d.owner?.name||'','','','','','','','',Number(d.transportCredit.toFixed(2)) ]});
 rows.push({style:'subtotal',cells:[t('statementTotal'),d.owner?.name||'','','','','','','','',Number(d.total.toFixed(2))]});
 rows.push({style:'grand',cells:['الإجمالي',d.owner?.name||'','','','','','','','','',Number(d.total.toFixed(2))]});
 if(d.owner)weeklyEntriesInRange(d.range,d.owner.id).forEach(x=>rows.push({style:'data',cells:['قيد أسبوعي تلقائي',x.supplier_name+' — '+x.week_start+' ← '+x.week_end+' — شروط الدفع: '+x.payment_terms,weeklyEntryStatus(x),x.logs_count,'','',x.gravel_trips,x.soil_trips,Number(x.equipment_amount.toFixed(2)),Number(x.material_amount.toFixed(2))+' / '+Number(x.transport_amount.toFixed(2)),Number(x.total_amount.toFixed(2))]}));
 rows.push({style:'data',cells:[t('prepared'),'','','','','',t('approvedBy'),'']});
 return rows;
}

function granted(s){return hasPerm(s);}
const vehicleById=id=>(DB.vehicles||[]).find(v=>v.id===id), driverById=id=>(DB.drivers||[]).find(d=>d.id===id);
let drvReportType='week', drvAnchor=new Date(), drvCustomFrom=iso(satOf(new Date())), drvCustomTo=iso(addDays(satOf(new Date()),6));
function drvPeriodRange(){
 if(drvReportType==='day'){const d=iso(drvAnchor);return {from:d,to:d};}
 if(drvReportType==='month'){const f=new Date(drvAnchor.getFullYear(),drvAnchor.getMonth(),1);const l=new Date(drvAnchor.getFullYear(),drvAnchor.getMonth()+1,0);return {from:iso(f),to:iso(l)};}
 if(drvReportType==='custom'){let a=drvCustomFrom||iso(new Date()),b=drvCustomTo||a;if(a>b)[a,b]=[b,a];return {from:a,to:b};}
 const s=satOf(drvAnchor);return {from:iso(s),to:iso(addDays(s,6))};
}
function drvPeriodLabel(){const r=drvPeriodRange();const name=t(drvReportType==='day'?'periodDay':drvReportType==='month'?'periodMonth':drvReportType==='custom'?'periodCustom':'periodWeek');return name+' — '+r.from+(r.from===r.to?'':' ← '+r.to);}
function visibleDriverLogs(){let logs=[...(DB.driverLogs||[])];if(me&&me.role==='supervisor')logs=logs.filter(l=>mySiteIds().includes(l.site_id));return logs;}
function driverReportData(range){
 const r=range||drvPeriodRange();
 const logs=(DB.driverLogs||[]).filter(l=>l.approval_status==='approved'&&l.work_date>=r.from&&l.work_date<=r.to);
 const vios=(DB.violations||[]).filter(v=>v.work_date>=r.from&&v.work_date<=r.to);
 const rows=(DB.drivers||[]).map(d=>{
  const ls=logs.filter(l=>l.driver_id===d.id), vs=vios.filter(v=>v.driver_id===d.id);
  const trips=ls.reduce((s,l)=>s+Number(l.trips||0),0), hours=ls.reduce((s,l)=>s+Number(l.hours||0),0);
  const deducted=vs.filter(v=>v.driver_fault).reduce((s,v)=>s+Number(v.amount||0),0);
  const bears=vs.filter(v=>!v.driver_fault).reduce((s,v)=>s+Number(v.amount||0),0);
  const salary=Number(d.salary||0);
  return {driver:d,vehicle:vehicleById(d.vehicle_id),trips,hours,days:hours/8,deducted,bears,salary,
   net:Math.max(0,salary-deducted),carried:Math.max(0,deducted-salary),
   sites:[...new Set(ls.map(l=>siteById(l.site_id)?.name||'—'))],logs:ls.length};
 });
 const sum=k=>rows.reduce((s,x)=>s+x[k],0);
 return {rows,trips:sum('trips'),hours:sum('hours'),deducted:sum('deducted'),bears:sum('bears'),salary:sum('salary'),net:sum('net')};
}
function violationTypeName(v){return t('v'+v.charAt(0).toUpperCase()+v.slice(1));}
function renderDrivers(){
 const canManage=granted('drivers'), isSup=me.role==='supervisor';
 const data=driverReportData();
 $('driversList').innerHTML=(DB.drivers||[]).map(d=>{
  const v=vehicleById(d.vehicle_id), row=data.rows.find(x=>x.driver.id===d.id);
  return `<div><strong>🚚 ${esc(d.name)}</strong><br>${t('vehicle')}: ${esc(v?.name||'—')}${v?.plate?` (${esc(v.plate)})`:''} · ${v?t(v.type==='vehicle'?'typeVehicle':'typeEquipment'):''}
  ${canManage&&row?`<br>${t('trips')}: ${money(row.trips)} · ${t('workHours')}: ${money(row.hours)} · ${t('deducted')}: ${money(row.deducted)} ${t('sar')}<br>${t('salary')}: ${money(row.salary)} ${t('sar')} · <strong>${t('netSalary')}: ${money(row.net)} ${t('sar')}</strong>${row.carried?`<br><span class="muted">${t('remainingCarried')}: ${money(row.carried)} ${t('sar')}</span>`:''}`:''}
  ${isOwner()?`<div class="row" style="margin-top:6px"><button class="danger" data-del-driver="${d.id}">${t('delete')}</button></div>`:''}</div>`;
 }).join('')||`<div class="empty-state">${t('noData')}</div>`;
 document.querySelectorAll('[data-del-driver]').forEach(b=>b.onclick=()=>{if(confirm(t('confirmDelete'))){DB.drivers=DB.drivers.filter(x=>x.id!==b.dataset.delDriver);audit('حذف سواق شركة');save();renderAll();}});
 $('addVehicleCard').style.display=isOwner()?'':'none';
 $('addDriverCard').style.display=isOwner()?'':'none';
 $('newDriverVehicle').innerHTML=(DB.vehicles||[]).map(v=>`<option value="${v.id}">${esc(v.name)}${v.plate?' ('+esc(v.plate)+')':''}</option>`).join('');
 $('drvLogCard').style.display=(isSup&&hasPerm('drivers'))?'':'none';
 $('drvLogDriver').innerHTML=(DB.drivers||[]).map(d=>`<option value="${d.id}">${esc(d.name)} — ${esc(vehicleById(d.vehicle_id)?.name||'')}</option>`).join('');
 const sites=isSup?DB.sites.filter(s=>mySiteIds().includes(s.id)):DB.sites;
 $('drvLogSite').innerHTML=sites.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('');
 if(!$('drvLogDate').value)$('drvLogDate').value=iso(new Date());
 $('tripCaps').innerHTML=[1,2,3,4,5,6,8,10].map(n=>`<button type="button" data-trips="${n}">${n} ${t('trips')}</button>`).join('');
 document.querySelectorAll('#tripCaps button').forEach(b=>b.onclick=()=>{$('drvLogTrips').value=b.dataset.trips;$('drvLogHours').value='';document.querySelectorAll('#tripCaps button').forEach(x=>x.classList.toggle('picked',x===b));});
 const logs=[...visibleDriverLogs()].sort((a,b)=>b.work_date.localeCompare(a.work_date));
 $('drvLogsList').innerHTML=logs.map(l=>{const d=driverById(l.driver_id);return `<div><strong>${esc(d?.name||'')}</strong> — ${esc(vehicleById(l.vehicle_id)?.name||'')} ${chip(l.approval_status)}<br>
 ${l.work_date} · ${t('site')}: ${esc(siteById(l.site_id)?.name||'—')} · ${Number(l.trips||0)?money(l.trips)+' '+t('trips'):money(l.hours)+' '+t('hours')}
 <br><span class="muted">${t('registeredBy')}: ${esc(nameTitle(userById(l.created_by)))}</span>${l.notes?`<br><span class="muted">${esc(l.notes)}</span>`:''}
 ${isOwner()?`<div class="row" style="margin-top:6px"><button class="danger" data-del-drvlog="${l.id}">${t('delete')}</button></div>`:''}</div>`;}).join('')||`<div class="empty-state">${t('noData')}</div>`;
 document.querySelectorAll('[data-del-drvlog]').forEach(b=>b.onclick=()=>{if(confirm(t('confirmDelete'))){DB.driverLogs=DB.driverLogs.filter(x=>x.id!==b.dataset.delDrvlog);audit('حذف شغل سواق');save();renderAll();}});
 $('violationsCard').style.display=canManage?'':'none';
 $('vioDriver').innerHTML=(DB.drivers||[]).map(d=>`<option value="${d.id}">${esc(d.name)} — ${esc(vehicleById(d.vehicle_id)?.name||'')}</option>`).join('');
 if(!$('vioDate').value)$('vioDate').value=iso(new Date());
 const vios=[...(DB.violations||[])].sort((a,b)=>b.work_date.localeCompare(a.work_date));
 $('violationsList').innerHTML=vios.map(v=>{const d=driverById(v.driver_id);return `<div><strong>${esc(d?.name||'')}</strong> — ${esc(vehicleById(v.vehicle_id)?.name||'')}<br>
 ${v.work_date} · ${violationTypeName(v.type)} · ${money(v.amount)} ${t('sar')} · <span class="chip ${v.driver_fault?'chip-rejected':'chip-approved'}">${v.driver_fault?t('deducted'):t('companyBears')}</span>
 ${v.notes?`<br><span class="muted">${esc(v.notes)}</span>`:''}
 ${isOwner()?`<div class="row" style="margin-top:6px"><button class="danger" data-del-vio="${v.id}">${t('delete')}</button></div>`:''}</div>`;}).join('')||`<div class="empty-state">${t('noData')}</div>`;
 document.querySelectorAll('[data-del-vio]').forEach(b=>b.onclick=()=>{if(confirm(t('confirmDelete'))){DB.violations=DB.violations.filter(x=>x.id!==b.dataset.delVio);audit('حذف مخالفة سواق');save();renderAll();}});
 $('drvReportCard').style.display=canManage?'':'none';
 document.querySelectorAll('#drvPeriodCaps button').forEach(b=>b.classList.toggle('picked',b.dataset.dperiod===drvReportType));
 $('drvCustomRange').classList.toggle('hidden',drvReportType!=='custom');
 if(document.activeElement!==$('drvReportFrom'))$('drvReportFrom').value=drvCustomFrom;
 if(document.activeElement!==$('drvReportTo'))$('drvReportTo').value=drvCustomTo;
 $('drvPeriodLine').textContent=drvPeriodLabel();
 $('drvReportArea').innerHTML=driversReportHTML();
}
function driversReportHTML(){
 const d=driverReportData();
 const head=`<tr><th>${t('driver')}</th><th>${t('vehicle')}</th><th>${t('site')}</th><th>${t('trips')}</th><th>${t('workHours')}</th><th>${t('days')}</th><th>${t('deducted')} (${t('sar')})</th><th>${t('salary')} (${t('sar')})</th><th>${t('netSalary')} (${t('sar')})</th></tr>`;
 const body=d.rows.map(x=>`<tr><td>${esc(x.driver.name)}</td><td>${esc(x.vehicle?.name||'—')}${x.vehicle?.plate?`<br><small>${esc(x.vehicle.plate)}</small>`:''}</td><td>${esc(x.sites.join('، ')||'—')}</td><td>${money(x.trips)}</td><td>${money(x.hours)}</td><td>${money(x.days)}</td><td>${money(x.deducted)}</td><td>${money(x.salary)}</td><td>${money(x.net)}</td></tr>`).join('');
 return `<div class="report-title">${companyLogo?`<img class="report-logo" src="${companyLogo}" alt="">`:''}<b>${t('company')}</b><span>${t('driversReport')} — ${esc(drvPeriodLabel())}</span></div>
 <div class="table-wrap"><table class="report">${head}${body}
 <tr class="section-total"><td>${t('grand')}</td><td></td><td></td><td>${money(d.trips)}</td><td>${money(d.hours)}</td><td>${money(d.hours/8)}</td><td>${money(d.deducted)}</td><td>${money(d.salary)}</td><td>${money(d.net)}</td></tr></table></div>
 ${d.bears?`<p class="muted">${t('companyBears')}: ${money(d.bears)} ${t('sar')}</p>`:''}
 <div class="grand-total"><small>${t('netSalary')} — ${t('grand')}</small>${money(d.net)} ${t('sar')}</div>
 <div class="signatures"><div>${t('prepared')}<span></span></div><div>${t('approvedBy')}<span></span></div></div>`;
}
function driversExcelRows(){
 const d=driverReportData(),rows=[
  ...(companyLogo?[{style:'logo',merge:true,text:''},{style:'logo',merge:true,text:''},{style:'logo',merge:true,text:''}]:[]),
  {style:'title',merge:true,text:t('company')},
  {style:'sub',merge:true,text:`${t('driversReport')} — ${drvPeriodLabel()}`},
  {style:'header',cells:[t('driver'),t('vehicle'),t('site'),t('trips'),t('workHours'),t('days'),t('deducted')+' ('+t('sar')+')',t('salary')+' ('+t('sar')+')',t('netSalary')+' ('+t('sar')+')']}];
 d.rows.forEach(x=>rows.push({style:'data',cells:[x.driver.name,(x.vehicle?.name||'—')+(x.vehicle?.plate?' ('+x.vehicle.plate+')':''),x.sites.join('، '),x.trips,x.hours,Number(x.days.toFixed(3)),Number(x.deducted.toFixed(2)),Number(x.salary.toFixed(2)),Number(x.net.toFixed(2))]}));
 rows.push({style:'grand',cells:[t('grand'),'','',d.trips,d.hours,Number((d.hours/8).toFixed(3)),Number(d.deducted.toFixed(2)),Number(d.salary.toFixed(2)),Number(d.net.toFixed(2))]});
 if(d.bears)rows.push({style:'data',cells:[t('companyBears'),'','','','','',Number(d.bears.toFixed(2)),'','']});
 rows.push({style:'data',cells:[t('prepared'),'','','','','','',t('approvedBy'),'']});
 return rows;
}
function shiftDrvPeriod(dir){
 if(drvReportType==='day')drvAnchor=addDays(drvAnchor,dir);
 else if(drvReportType==='month')drvAnchor=new Date(drvAnchor.getFullYear(),drvAnchor.getMonth()+dir,1);
 else if(drvReportType==='custom'){const r=drvPeriodRange();const len=Math.round((new Date(r.to)-new Date(r.from))/86400000)+1;drvCustomFrom=iso(addDays(new Date(r.from+'T12:00:00'),dir*len));drvCustomTo=iso(addDays(new Date(r.to+'T12:00:00'),dir*len));}
 else drvAnchor=addDays(drvAnchor,dir*7);
 renderDrivers();
}

function renderApprovals(){
 const editReqs=DB.logs.filter(l=>l.pending_edit);
 const editHTML=editReqs.length?`<div><strong>${t('editRequests')}</strong></div>`+editReqs.map(l=>`<div><strong>${esc(eqById(l.equipment_id)?.name||'')}</strong> ${chip(l.approval_status)}<br><span class="muted">${t('registeredBy')}: ${esc(nameTitle(userById(l.created_by)))}</span>${pendingEditInfo(l)}${isSystemAdmin()?`<div class="row" style="margin-top:6px"><button class="green" data-approve-edit="${l.id}">${t('approveEdit')}</button><button class="danger" data-reject-edit="${l.id}">${t('rejectEdit')}</button></div>`:''}</div>`).join(''):'';
 const pend=DB.logs.filter(l=>l.approval_status==='pending');
 $('approvalsList').innerHTML=editHTML+pend.map(l=>{const e=eqById(l.equipment_id);return `<div><strong>${esc(e?.name||'')}</strong>${e?repeatBadge(logCountFor(e.id)):''} — ${esc(ownerById(e?.owner_id)?.name||'')} ${chip('pending')}<br>
 ${l.work_date} · ${t('site')}: ${esc(siteById(l.site_id)?.name||'—')} · ${l.hours} ${t('hours')} · ${t('idleHours')}: ${l.idle_hours||0} · ردود بحص: ${money(l.gravel_trips||0)} · ردود تراب: ${money(l.soil_trips||0)} · ${t('meter')}: ${l.meter_start??'—'} ← ${l.meter_end??'—'} · ${statusName(l.status)}<br><span class="muted">${t('registeredBy')}: ${esc(nameTitle(userById(l.created_by)))}</span>${lateInfo(l)}
 ${dualInfo(l)}${l.attachment_photo?`<br><img class="thumb" src="${l.attachment_photo}" alt="كرت التشغيل">`:''}${canEditLog(l)?`<div class="row" style="margin-top:6px"><button data-edit-log="${l.id}">${t('edit')}</button></div>`:''}${canApproveLog(l)?`<div class="row" style="margin-top:6px"><button class="green" data-approve="${l.id}">${t('approve')}</button><button class="danger" data-reject="${l.id}">${t('reject')}</button></div>`:`<div class="muted">${isDualLog(l)?t('awaitingDualApproval'):t('awaitingOwnerApproval')}</div>`}</div>`;}).join('')||`<div class="empty-state">${t('noData')}</div>`;
 const dpend=(DB.driverLogs||[]).filter(l=>l.approval_status==='pending');
 if(dpend.length)$('approvalsList').innerHTML=((pend.length||editReqs.length)?$('approvalsList').innerHTML:'')+dpend.map(l=>{const d=driverById(l.driver_id);return `<div><strong>🚚 ${esc(d?.name||'')}</strong> — ${esc(vehicleById(l.vehicle_id)?.name||'')} ${chip('pending')}<br>
 ${l.work_date} · ${t('site')}: ${esc(siteById(l.site_id)?.name||'—')} · ${Number(l.trips||0)?money(l.trips)+' '+t('trips'):money(l.hours)+' '+t('hours')}<br><span class="muted">${t('registeredBy')}: ${esc(nameTitle(userById(l.created_by)))}</span>
 <div class="row" style="margin-top:6px"><button class="green" data-dapprove="${l.id}">${t('approve')}</button><button class="danger" data-dreject="${l.id}">${t('reject')}</button></div></div>`;}).join('');
 const dset=(id,st)=>{const l=(DB.driverLogs||[]).find(x=>x.id===id);if(l){l.approval_status=st;audit((st==='approved'?'اعتماد':'رفض')+' شغل سواق '+(driverById(l.driver_id)?.name||''));save();renderAll();}};
 document.querySelectorAll('[data-dapprove]').forEach(b=>b.onclick=()=>dset(b.dataset.dapprove,'approved'));
 document.querySelectorAll('[data-dreject]').forEach(b=>b.onclick=()=>dset(b.dataset.dreject,'rejected'));
 const set=(id,st)=>{const l=DB.logs.find(x=>x.id===id);if(!l)return;if(!canApproveLog(l)){alert(isDualLog(l)?t('dualApprovalOnly'):t('ownerApprovalOnly'));return;}
  if(st==='rejected'){const reason=prompt('سبب الرفض');if(!reason)return;l.rejection_reason=reason;}
  if(isDualLog(l)){const slot=approvalSlot();if(st==='rejected'){l.approval_status='rejected';}else{l[slot+'_approved_by']=me.id;l[slot+'_approved_at']=new Date().toISOString();l.approval_status=(l.monitor_approved_by&&l.supervisor_approved_by)?'approved':'pending';}
   audit((st==='approved'?'اعتماد '+(slot==='monitor'?'المراقب':'المشرف'):'رفض')+' ليومية صاحب معدة '+(eqById(l.equipment_id)?.name||'')+' — '+t('registeredBy')+': '+nameTitle(userById(l.created_by))+' — الحالة: '+l.approval_status);}
  else{l.approval_status=st;audit((st==='approved'?'اعتماد':'رفض')+(l.is_late?' يومية منسية ':' يومية ')+(eqById(l.equipment_id)?.name||'')+' — '+t('registeredBy')+': '+nameTitle(userById(l.created_by))+(l.is_late?' — '+t('lateReason')+': '+(l.late_reason||'—'):''));}
  if(l.approval_status==='approved'){const e=eqById(l.equipment_id);if(e&&l.meter_end!=null)e.current_meter=Math.max(Number(e.current_meter||0),Number(l.meter_end));}
  save();renderAll();};
 document.querySelectorAll('#approvalsList [data-edit-log]').forEach(b=>b.onclick=()=>startEditLog(b.dataset.editLog));
 const decideEdit=(id,ok)=>{const l=DB.logs.find(x=>x.id===id);if(!l||!l.pending_edit||!isSystemAdmin())return;const p=l.pending_edit,before=logSummary(l),creator=userById(l.created_by);
  if(ok){const wasContractor=creator?.role==='contractor'||l.requires_dual_approval;
   Object.assign(l,{equipment_id:p.equipment_id,site_id:p.site_id,work_date:p.work_date,hours:p.hours,idle_hours:p.idle_hours||0,meter_start:p.meter_start??null,meter_end:p.meter_end??null,status:p.status||'work',notes:p.notes||'',driver_name:p.driver_name||'',regular_hours:p.regular_hours??p.hours,overtime_hours:p.overtime_hours||0,downtime_hours:p.downtime_hours??p.idle_hours??0,gravel_trips:p.gravel_trips||0,gravel_trip_price:p.gravel_trip_price??gravelTripPriceDefault,soil_trips:p.soil_trips||0,soil_trip_price:p.soil_trip_price??soilTripPriceDefault,attachment_photo:p.attachment_photo||l.attachment_photo||'',gps_location:p.gps_location||'',calc_mode:p.calc_mode||l.calc_mode,billing_unit:p.billing_unit||l.billing_unit,unit_rate:p.unit_rate??l.unit_rate,overtime_rate:overtimeRateFor(eqById(p.equipment_id)?.daily_rate??l.daily_rate),ownership_type:p.ownership_type||l.ownership_type,is_late:p.work_date<iso(new Date()),late_reason:p.work_date<iso(new Date())?(p.late_reason||''):'',approval_status:wasContractor?'pending':(isAutoApprovedRecorder(creator)?'approved':'pending'),requires_dual_approval:!!wasContractor,monitor_approved_by:null,monitor_approved_at:null,supervisor_approved_by:null,supervisor_approved_at:null,daily_rate:eqById(p.equipment_id)?.daily_rate??l.daily_rate});
   audit('موافقة مدير النظام على تعديل يومية — قبل: '+before+' — بعد: '+logSummary(l)+' — طلب التعديل: '+nameTitle(userById(l.edit_requested_by)));}
  else audit('رفض مدير النظام طلب تعديل يومية — قبل: '+before+' — المطلوب: '+logSummary(p)+' — طلب التعديل: '+nameTitle(userById(l.edit_requested_by)));
  l.pending_edit=null;l.edit_requested_by=null;l.edit_requested_at=null;save();renderAll();};
 document.querySelectorAll('[data-approve-edit]').forEach(b=>b.onclick=()=>decideEdit(b.dataset.approveEdit,true));
 document.querySelectorAll('[data-reject-edit]').forEach(b=>b.onclick=()=>decideEdit(b.dataset.rejectEdit,false));
 document.querySelectorAll('[data-approve]').forEach(b=>b.onclick=()=>set(b.dataset.approve,'approved'));
 document.querySelectorAll('[data-reject]').forEach(b=>b.onclick=()=>set(b.dataset.reject,'rejected'));
 $('auditList').innerHTML=DB.audit.slice(0,30).map(a=>`<div>${esc(a.action)}<br><span class="muted">${esc(userById(a.actor_id)?nameTitle(userById(a.actor_id)):a.actor)} · ${new Date(a.created_at).toLocaleString(lang==='ar'?'ar-SA':'en-GB')}</span></div>`).join('')||`<div class="empty-state">${t('noData')}</div>`;
}

async function loadAccountRequests(){
 if(!sb||!isOwner()){accountRequests=[];return;}
 const {data,error}=await sb.rpc('list_account_requests');
 if(error){accountRequests=[];const m=$('accountRequestsMsg');if(m)m.textContent='طلبات الحسابات محتاجة تشغيل account-requests.sql في Supabase الأول.';return;}
 accountRequests=data||[];
}
function resetTargetUser(){return userById($('resetPinUser')?.value);}
function syncResetTarget(){
 const u=resetTargetUser(), el=$('resetPinTarget'), btn=$('resetPinBtn');if(!el)return;
 el.textContent=u?`إعادة تعيين كلمة مرور: ${nameTitle(u)}`:'إعادة تعيين كلمة مرور: اختر الحساب';
 if(btn)btn.textContent=u?`حفظ كلمة المرور الجديدة لحساب ${nameTitle(u)}`:'إعادة التعيين';
}
async function functionError(error,data){
 if(data?.error)return data.error;
 try{const body=await error?.context?.clone?.().json();if(body?.error)return body.error;}catch(e){}
 try{const txt=await error?.context?.clone?.().text();if(txt)return txt;}catch(e){}
 return error?.message||'خطأ غير معروف';
}
function renderAccountRequests(){
 const card=$('accountRequestsCard');if(!card)return;
 card.classList.toggle('hidden',!isOwner());if(!isOwner())return;
 $('accountRequestsList').innerHTML=accountRequests.map(r=>`<div>
  <strong>${r.kind==='create'?t('createRequest'):t('resetRequest')}</strong> <span class="chip chip-pending">${t('pending')}</span><br>
  ${esc(r.full_name||'—')} · ${esc(r.national_id)}${r.requested_role?' · '+roleName(r.requested_role):''}${r.job_title?' · '+(lang==='en'?'Title: ':'المسمى: ')+esc(titleLabel(r.job_title)):''}
  ${r.phone?`<br>${esc(r.phone)}`:''}${r.note?`<br><span class="muted">${esc(r.note)}</span>`:''}
  <br><span class="muted">${new Date(r.created_at).toLocaleString(lang==='ar'?'ar-SA':'en-GB')}</span>
  <div class="row" style="margin-top:6px">
   ${r.kind==='create'
     ?`<button class="green" data-req-approve="${r.id}">${t('prepareApprove')}</button>`
     :`<button class="green" data-req-reset="${r.id}">${t('prepareReset')}</button><button class="secondary" data-req-done="${r.id}">${t('markDone')}</button>`}
   <button class="danger" data-req-reject="${r.id}">${t('reject')}</button>
  </div></div>`).join('')||`<div class="empty-state">${t('noRequests')}</div>`;
 const find=id=>accountRequests.find(r=>r.id===id);
 document.querySelectorAll('[data-req-approve]').forEach(b=>b.onclick=()=>{
  const r=find(b.dataset.reqApprove);if(!r)return;
  pendingCreateRequestId=r.id;
  $('newUserName').value=r.full_name||'';$('newUserNationalId').value=r.national_id;$('newUserRole').value=r.requested_role||'supervisor';$('newUserJobTitle').innerHTML=jobTitleOptions(r.job_title||'');$('newUserJobTitleCustom').value=r.job_title&&!JOB_TITLES.includes(r.job_title)?r.job_title:'';syncJobTitleCustom('newUserJobTitle','newUserJobTitleCustomWrap');$('newUserPin').value='';
  $('adminCard').scrollIntoView({behavior:'smooth'});$('newUserPin').focus();
  $('createUserMsg').textContent='طلب معتمد للتجهيز: '+(r.requested_role==='contractor'?'اختر صاحب المعدات وحط':r.requested_role==='accountant'?'المحاسب له كشف الحساب افتراضيًا، حط':'اختر موقع العمل وحط')+' كلمة مرور مؤقتة ثم اضغط إنشاء الحساب.';
 });
 document.querySelectorAll('[data-req-reset]').forEach(b=>b.onclick=()=>{
  const r=find(b.dataset.reqReset);if(!r)return;
  pendingResetRequestId=r.id;
  if(r.target_user_id&&userById(r.target_user_id))$('resetPinUser').value=r.target_user_id;syncResetTarget();
  $('resetPinValue').value='';$('adminCard').scrollIntoView({behavior:'smooth'});$('resetPinValue').focus();
  const tu=resetTargetUser();$('resetPinMsg').textContent=tu?`طلب إعادة تعيين كلمة مرور: ${nameTitle(tu)}. حط كلمة المرور الجديدة المؤقتة ثم اضغط الحفظ، وسلّمها لصاحبها مباشرة.`:'طلب إعادة تعيين: اختر الحساب الصحيح أولًا، ثم حط كلمة المرور الجديدة المؤقتة.';
 });
 const process=async(id,status)=>{
  const {error}=await sb.rpc('process_account_request',{p_id:id,p_status:status});
  if(error){$('accountRequestsMsg').textContent='ما اتعالجش الطلب: '+error.message;return false;}
  await loadAccountRequests();renderAccountRequests();return true;
 };
 document.querySelectorAll('[data-req-reject]').forEach(b=>b.onclick=async()=>{if(confirm(t('reject')+'؟'))await process(b.dataset.reqReject,'rejected');});
 document.querySelectorAll('[data-req-done]').forEach(b=>b.onclick=()=>process(b.dataset.reqDone,'done'));
}
function renderAccount(){
 $('accountInfo').innerHTML=`<div><strong>${esc(nameTitle(me))}</strong><br>${esc(me.national_id)}<br>
 ${isOwner()?t('allEquipment'):isContractor()?t('myEquipment')+' — '+esc(ownerById(me.owner_id)?.name||''):isAccountant()?(lang==='en'?'Equipment owners account statement':'كشف حساب أصحاب المعدات'):''}</div>
 ${(isOwner()||hasPerm('report'))?reportData().groups.map(g=>`<div class="owner-total-box"><span>${t('ownerPeriodTotal')} — ${esc(g.owner.name)}</span><strong>${money(g.total)} ${t('sar')}</strong><small>${t('site')}: ${esc(g.sites.join('، '))}</small></div>`).join(''):''}`;
 $('logoCard').style.display=isOwner()?'':'none';$('tripSettingsCard').style.display=(isOwner()||(isAccountant()&&hasPerm('owners')))?'':'none';if(document.activeElement!==$('setGravelPrice'))$('setGravelPrice').value=gravelTripPriceDefault;if(document.activeElement!==$('setSoilPrice'))$('setSoilPrice').value=soilTripPriceDefault;$('siteAssignCard').style.display=isOwner()?'':'none';applyLogo();
 $('permCard').style.display=canManagePermissions()?'':'none';
 $('adminCard').style.display=isOwner()?'':'none';
 if(canManagePermissions()){
  const sel=$('permUser'), cur=sel.value;
  sel.innerHTML=DB.users.filter(u=>u.role!=='owner').map(u=>`<option value="${u.id}">${esc(nameTitle(u))}</option>`).join('');
  if(cur&&userById(cur))sel.value=cur;
  const u=userById(sel.value);
  $('permChecks').innerHTML=SECTIONS.map(s=>{const inherent=u?.role==='accountant'&&s==='statement';return `<div><label style="margin:4px 0"><input type="checkbox" data-perm="${s}" ${inherent||(u?.permissions||[]).includes(s)?'checked':''} ${inherent?'disabled':''} style="width:auto"> ${t('perm'+s.charAt(0).toUpperCase()+s.slice(1))}${inherent?(lang==='en'?' (default for accountant)':' (افتراضي للمحاسب)'):''}</label></div>`;}).join('');
 }
 if(isOwner()){
  $('newUserSite').innerHTML=DB.sites.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');
  $('newUserOwner').innerHTML=DB.owners.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');
  const resetSel=$('resetPinUser'), resetCur=resetSel.value;resetSel.innerHTML=DB.users.map(u=>`<option value="${u.id}">${esc(nameTitle(u))}</option>`).join('');if(resetCur&&userById(resetCur))resetSel.value=resetCur;syncResetTarget();
  const editSel=$('editTitleUser'), editCur=editSel.value;
  editSel.innerHTML=DB.users.map(u=>`<option value="${u.id}">${esc(nameTitle(u))}</option>`).join('');
  if(editCur&&userById(editCur))editSel.value=editCur;
  const eu=userById(editSel.value);
  if(document.activeElement!==$('editJobTitle')&&document.activeElement!==$('editJobTitleCustom')){
   $('editJobTitle').innerHTML=jobTitleOptions(eu?.job_title);
   $('editJobTitleCustom').value=eu&&eu.job_title&&!JOB_TITLES.includes(eu.job_title)?eu.job_title:'';
   syncJobTitleCustom('editJobTitle','editJobTitleCustomWrap');
  }
  if(document.activeElement!==$('newUserJobTitle')&&document.activeElement!==$('newUserJobTitleCustom')&&!$('newUserJobTitle').options.length){
   $('newUserJobTitle').innerHTML=jobTitleOptions('');
   syncJobTitleCustom('newUserJobTitle','newUserJobTitleCustomWrap');
  }
  const assignSel=$('assignUser'),assignCur=assignSel.value;
  assignSel.innerHTML=DB.users.filter(u=>u.role==='supervisor').map(u=>`<option value="${u.id}">${esc(nameTitle(u))}</option>`).join('');
  if(assignCur&&userById(assignCur))assignSel.value=assignCur;
  const au=userById(assignSel.value),assigned=new Set(au?mySiteIds(au):[]);
  $('assignSites').innerHTML=DB.sites.map(x=>`<div><label style="margin:4px 0"><input type="checkbox" data-assign-site="${x.id}" ${assigned.has(x.id)?'checked':''} style="width:auto"> ${esc(x.name)}</label></div>`).join('')||`<div class="muted">${t('noData')}</div>`;
  renderAccountRequests();
 }
}
function renderAll(){renderTabs();renderHome();renderOwners();renderProjects();renderLogs();renderReport();renderWeeklyReports();renderStatement();renderDrivers();renderApprovals();renderAccount();showTab(currentTab);}
function loginAs(u){me=u;if(u.role==='owner')loadAccountRequests().then(()=>renderAccountRequests());document.body.classList.remove('login-mode');$('demoBanner').classList.add('hidden');$('loginView').classList.add('hidden');$('appView').classList.remove('hidden');$('tabs').classList.remove('hidden');$('logout').classList.remove('hidden');currentTab='home';renderAll();}
function logout(){me=null;document.body.classList.add('login-mode');$('demoBanner').classList.remove('hidden');$('loginView').classList.remove('hidden');$('appView').classList.add('hidden');$('tabs').classList.add('hidden');$('logout').classList.add('hidden');}
$('contractorPrevWeek').onclick=()=>{contractorWeekStart=addDays(contractorWeekStart,-7);renderContractorWeek();};
$('contractorThisWeek').onclick=()=>{contractorWeekStart=satOf(new Date());renderContractorWeek();};
$('contractorNextWeek').onclick=()=>{contractorWeekStart=addDays(contractorWeekStart,7);renderContractorWeek();};
$('loginBtn').onclick=async()=>{
 const id=$('nationalId').value.replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim(), pin=$('password').value.trim();
 if(!sb){$('loginMsg').textContent='لسه ما اتحطتش إعدادات Supabase في config.js';return;}
 if(!/^[12]\d{9}$/.test(id)||!/^[A-Za-z0-9!@#$%^&*._+\-]{6,20}$/.test(pin)){$('loginMsg').textContent=t('badLogin');return;}
 $('loginMsg').textContent='جاري الدخول…';
 const {error}=await sb.auth.signInWithPassword({email:'id'+id+'@equipment.atharaltamayoz.sa',password:pin});
 if(error){$('loginMsg').textContent=t('badLogin');return;}
 try{const myProfile=await loadState();const u=DB.users.find(x=>x.id===myProfile.id);if(!u)throw new Error('no profile');$('loginMsg').textContent='';loginAs(u);}
 catch(e){await sb.auth.signOut();$('loginMsg').textContent='الحساب مش مفعّل في نظام المعدات، كلم صاحب الشركة.';}
};

const cleanId=v=>String(v||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g,'');
$('showCreateRequestBtn').onclick=()=>{$('createRequestView').classList.toggle('hidden');$('resetRequestView').classList.add('hidden');};
$('showResetRequestBtn').onclick=()=>{$('resetRequestView').classList.toggle('hidden');$('createRequestView').classList.add('hidden');if(!$('resetReqNationalId').value)$('resetReqNationalId').value=$('nationalId').value;};
async function submitAccountRequest(kind){
 const isCreate=kind==='create';
 const msg=$(isCreate?'createRequestMsg':'resetRequestMsg');
 const body={
  p_kind:kind,
  p_full_name:$(isCreate?'reqName':'resetReqName').value.trim(),
  p_national_id:cleanId($(isCreate?'reqNationalId':'resetReqNationalId').value),
  p_requested_role:isCreate?$('reqRole').value:null,
  p_job_title:isCreate?resolveJobTitle('reqJobTitle','reqJobTitleCustom'):'',
  p_phone:$(isCreate?'reqPhone':'resetReqPhone').value.trim(),
  p_note:$(isCreate?'reqNote':'resetReqNote').value.trim()
 };
 if(!sb||!/^[12]\d{9}$/.test(body.p_national_id)||(isCreate&&(!body.p_full_name||($('reqJobTitle').value==='__custom'&&!body.p_job_title)))){msg.textContent=t('fillRequired');return;}
 msg.textContent='…';
 const {error}=await sb.rpc('submit_account_request',body);
 if(error){msg.textContent=t('requestFailed');return;}
 msg.textContent=t('requestSent');
}
$('reqJobTitle').onchange=()=>syncJobTitleCustom('reqJobTitle','reqJobTitleCustomWrap');
$('submitCreateRequestBtn').onclick=()=>submitAccountRequest('create');
$('submitResetRequestBtn').onclick=()=>submitAccountRequest('reset');
$('logout').onclick=async()=>{if(sb)await sb.auth.signOut();logout();};
$('langBtn').onclick=()=>{lang=lang==='ar'?'en':'ar';applyLang();};
document.querySelectorAll('[data-scroll]').forEach(b=>b.onclick=()=>{const e=$(b.dataset.scroll);if(e)e.scrollIntoView({behavior:'smooth'});});
function setLogMore(open){const m=$('logMore'),b=$('logMoreBtn');if(!m||!b)return;m.classList.toggle('hidden',!open);b.setAttribute('aria-expanded',open?'true':'false');b.textContent=open?'إخفاء التفاصيل الإضافية ▴':'المزيد — تفاصيل إضافية ▾';}
function openLogForm(){setLogMore(false);showTab('logs');renderLogs();const card=$('logFormCard');card.scrollIntoView({behavior:'smooth',block:'start'});setTimeout(()=>$('logEquipment').focus(),350);}
$('homeAddLogBtn').onclick=openLogForm;
$('openLogFormBtn').onclick=openLogForm;
if($('logMoreBtn'))$('logMoreBtn').onclick=()=>setLogMore($('logMore').classList.contains('hidden'));
$('eqSearch').oninput=renderOwners;$('eqOwnershipFilter').onchange=renderOwners;$('projSearch').oninput=renderProjects;
$('logOwner').onchange=()=>{const ownerId=$('logOwner').value;$('logEquipment').value='';renderLogs();if($('logMaterialSupplier')&&!$('logMaterialSupplierName').value.trim())$('logMaterialSupplier').value=ownerId;syncLogAuto();};
$('logEquipment').onchange=()=>{const e=eqById($('logEquipment').value);if(e&&$('logOwner'))$('logOwner').value=e.owner_id;syncLogAuto();};
$('logAddEquipmentBtn').onclick=()=>{const ownerId=$('logOwner').value;showTab('owners');renderOwners();if($('newEqOwner'))$('newEqOwner').value=ownerId;$('addEqCard').scrollIntoView({behavior:'smooth',block:'start'});};
['logSearch','logFilterSite','logFilterOwner','logFilterStatus','logFilterFrom','logFilterTo'].forEach(id=>$(id).oninput=renderLogs);
$('logFilterClear').onclick=()=>{['logSearch','logFilterSite','logFilterOwner','logFilterStatus','logFilterFrom','logFilterTo'].forEach(id=>$(id).value='');renderLogs();};['logHours','logOvertime','logDowntime','logGravelTrips','logGravelPrice','logGravelMaterialPrice','logSoilTrips','logSoilPrice','logSoilMaterialPrice','logMaterialSupplierName','logMaterialTransporterName'].forEach(id=>$(id).oninput=syncLogAuto);['logMaterialSupplier','logMaterialTransporterType','logMaterialTransporter'].forEach(id=>$(id).onchange=syncLogAuto);
$('logPhoto').onchange=e=>{const f=e.target.files[0];if(!f)return;const img=new Image(),url=URL.createObjectURL(f);img.onload=()=>{const c=document.createElement('canvas'),scale=Math.min(1,900/img.width);c.width=img.width*scale;c.height=img.height*scale;c.getContext('2d').drawImage(img,0,0,c.width,c.height);logPhotoData=c.toDataURL('image/jpeg',.72);$('logPhotoPreview').src=logPhotoData;$('logPhotoPreview').classList.remove('hidden');URL.revokeObjectURL(url);};img.src=url;};
$('logGpsBtn').onclick=()=>{if(!navigator.geolocation){$('logMsg').textContent='GPS غير متاح على هذا الجهاز';return;}navigator.geolocation.getCurrentPosition(pos=>{$('logGps').value=pos.coords.latitude.toFixed(6)+','+pos.coords.longitude.toFixed(6);},()=>{$('logMsg').textContent='ما قدرناش نلتقط GPS، فعّل الموقع وحاول تاني';},{timeout:8000});};
$('newEqName').oninput=e=>{if(PRESETS[e.target.value]!=null){$('newEqRate').value=PRESETS[e.target.value];$('newEqOtRate').value=overtimeRateFor(PRESETS[e.target.value]);}};
$('newEqRate').oninput=e=>{$('newEqOtRate').value=overtimeRateFor(e.target.value);};
$('addOwnerBtn').onclick=()=>{
 const name=$('newOwnerName').value.trim(),phone=$('newOwnerPhone').value.trim(),vat=$('newOwnerVat').value.trim();
 if(!name||(phone&&!/^05\d{8}$/.test(phone))||(vat&&!/^\d{15}$/.test(vat))){$('ownerMsg').textContent='راجع الاسم والجوال 05xxxxxxxx والرقم الضريبي 15 رقم';return;}
 const data={name,separate:$('newOwnerSeparate').value==='1',contact_person:$('newOwnerContact').value.trim(),phone,vat_number:vat,payment_terms:$('newOwnerTerms').value||DEFAULT_PAYMENT_TERMS,notes:$('newOwnerNotes').value.trim()};
 if(editingOwnerId)Object.assign(ownerById(editingOwnerId),data);else DB.owners.push({id:nid('own'),...data});
 audit((editingOwnerId?'تعديل مورد/صاحب معدات: ':'إضافة مورد/صاحب معدات: ')+name);editingOwnerId=null;save();
 ['newOwnerName','newOwnerContact','newOwnerPhone','newOwnerVat','newOwnerNotes'].forEach(id=>$(id).value='');$('newOwnerTerms').value=DEFAULT_PAYMENT_TERMS;$('ownerMsg').textContent=t('saved');renderAll();
};
$('addEqBtn').onclick=()=>{
 const name=$('newEqName').value.trim(),rate=Number($('newEqRate').value),plate=$('newEqPlate').value.trim();
 if(!name||!(rate>0)||!$('newEqOwner').value){$('eqMsg').textContent=t('fillRequired');return;}
 if(plate&&DB.equipment.some(e=>e.plate_serial===plate&&e.id!==editingEqId)){$('eqMsg').textContent='رقم اللوحة/التسلسلي مكرر';return;}
 const data={owner_id:$('newEqOwner').value,name,daily_rate:rate,plate_serial:plate,ownership_type:$('newEqOwnership').value,contract_type:$('newEqContract').value,billing_unit:$('newEqBilling').value,unit_rate:rate,overtime_rate:overtimeRateFor(rate),monthly_target_hours:Number($('newEqMonthlyHours').value||260),current_meter:Number($('newEqMeter').value||0),last_maintenance_meter:Number($('newEqLastMaintenance').value||0),equipment_status:$('newEqStatus').value};
 if(editingEqId)Object.assign(eqById(editingEqId),data);else DB.equipment.push({id:nid('eq'),...data});
 audit((editingEqId?'تعديل معدة: ':'إضافة معدة: ')+name);editingEqId=null;save();$('newEqName').value='';$('newEqPlate').value='';$('newEqRate').value='';$('eqMsg').textContent=t('saved');renderAll();
};
$('saveProjectBtn').onclick=()=>{
 const name=$('projName').value.trim();if(!name){$('projectMsg').textContent='اسم المشروع إلزامي';return;}
 const data={name,city_district:$('projCity').value.trim(),gps_coordinates:$('projGps').value.trim(),site_engineer:$('projEngineer').value.trim(),status:$('projStatus').value};
 if(editingProjectId)Object.assign(siteById(editingProjectId),data);else DB.sites.push({id:nid('site'),...data});
 audit((editingProjectId?'تعديل مشروع/موقع: ':'إضافة مشروع/موقع: ')+name);editingProjectId=null;save();
 ['projName','projCity','projGps','projEngineer'].forEach(id=>$(id).value='');$('projectMsg').textContent=t('saved');renderAll();
};
$('logDate').onchange=syncLateReason;
$('cancelEditBtn').onclick=cancelEditLog;
$('addLogBtn').onclick=()=>{
 if(!isOwner()&&!isContractor()&&!(me.role==='supervisor'&&hasPerm('logs'))){$('logMsg').textContent=t('siteOnly');return;}
 const e=eqById($('logEquipment').value),hours=Number($('logHours').value),date=$('logDate').value;
 if(isContractor()&&e&&e.owner_id!==me.owner_id){$('logMsg').textContent=t('ownEquipmentOnly');return;}
 if(!e||!date||!(hours>0)||hours>24){$('logMsg').textContent=t('fillRequired');return;}
 if(date>iso(new Date())){$('logMsg').textContent=t('futureDate');return;}
 const isLate=date<iso(new Date()), lateReason=$('logLateReason').value.trim();
 if(lateOver48Blocked(date)){$('logMsg').textContent='اليومية المنسية أكثر من 48 ساعة محتاجة صلاحية خاصة من مدير المشروع أو مدير النظام.';return;}
 if(isLate&&!lateReason){syncLateReason();$('logMsg').textContent=t('lateReasonRequired');$('logLateReason').focus();return;}
 const site=$('logSite').value;if(me.role==='supervisor'&&!mySiteIds().includes(site)){$('logMsg').textContent=t('siteOnly');return;}
 if(!site){$('logMsg').textContent=t('fillRequired');return;}
 const gravelTrips=Number($('logGravelTrips').value||0),soilTrips=Number($('logSoilTrips').value||0),materialFields=logMaterialFields(e);
 if((gravelTrips>0||soilTrips>0)&&!materialFields.material_supplier_name){$('logMsg').textContent='اختر مورد المواد أو اكتب اسمه';return;}
 if((gravelTrips>0||soilTrips>0)&&materialFields.material_transporter_type==='other'&&!materialFields.material_transporter_name){$('logMsg').textContent='اختر الناقل أو اكتب اسمه';return;}
 if(canSeeMoney()&&(Number($('logGravelMaterialPrice').value||0)>Number($('logGravelPrice').value||gravelTripPriceDefault)||Number($('logSoilMaterialPrice').value||0)>Number($('logSoilPrice').value||soilTripPriceDefault))){$('logMsg').textContent='سعر المادة لا يزيد عن سعر الرد الشامل';return;}
 const meterStart=$('logMeterStart').value===''?null:Number($('logMeterStart').value),meterEnd=$('logMeterEnd').value===''?null:Number($('logMeterEnd').value);
 if(meterStart!=null&&meterEnd!=null&&meterEnd<meterStart){$('logMsg').textContent='عداد النهاية لازم يكون أكبر من أو يساوي عداد البداية';return;}
 const spec={driver_name:$('logDriverName').value.trim(),regular_hours:hours,overtime_hours:Number($('logOvertime').value||0),downtime_hours:Number($('logDowntime').value||0),gravel_trips:gravelTrips,gravel_trip_price:canSeeMoney()?Number($('logGravelPrice').value||gravelTripPriceDefault):gravelTripPriceDefault,gravel_material_price:canSeeMoney()?Number($('logGravelMaterialPrice').value||0):0,soil_trips:soilTrips,soil_trip_price:canSeeMoney()?Number($('logSoilPrice').value||soilTripPriceDefault):soilTripPriceDefault,soil_material_price:canSeeMoney()?Number($('logSoilMaterialPrice').value||0):0,...materialFields,attachment_photo:logPhotoData,gps_location:$('logGps').value.trim(),calc_mode:'spec',billing_unit:e.billing_unit||'day',unit_rate:e.unit_rate??e.daily_rate,overtime_rate:overtimeRateFor(e.daily_rate),ownership_type:eqOwnership(e)};
 if(editingLogId){const l=DB.logs.find(x=>x.id===editingLogId);if(!l||!canEditLog(l)){cancelEditLog();return;}
  if(!isOwner()){const before=logSummary(l);
   l.pending_edit={equipment_id:e.id,site_id:site,work_date:date,hours,idle_hours:Number($('logIdle').value||0),meter_start:meterStart,meter_end:meterEnd,status:$('logStatus').value,notes:$('logNotes').value.trim(),late_reason:isLate?lateReason:'',...spec};
   l.edit_requested_by=me.id;l.edit_requested_at=new Date().toISOString();
   audit('طلب تعديل يومية معدة بانتظار موافقة صاحب الشركة/مدير النظام — قبل: '+before+' — بعد: '+logSummary(l.pending_edit));
   cancelEditLog();save();renderAll();$('logMsg').textContent=t('editRequestSent');return;}
  const before=logSummary(l),creator=userById(l.created_by),wasContractor=creator?.role==='contractor'||l.requires_dual_approval;
  Object.assign(l,{equipment_id:e.id,site_id:site,work_date:date,hours,idle_hours:Number($('logIdle').value||0),
   meter_start:meterStart,meter_end:meterEnd,...spec,
   status:$('logStatus').value,notes:$('logNotes').value.trim(),is_late:isLate,late_reason:isLate?lateReason:'',
   approval_status:wasContractor?'pending':(isAutoApprovedRecorder(creator)?'approved':'pending'),requires_dual_approval:!!wasContractor,
   monitor_approved_by:null,monitor_approved_at:null,supervisor_approved_by:null,supervisor_approved_at:null,daily_rate:e.daily_rate,pending_edit:null,edit_requested_by:null,edit_requested_at:null});
  audit('تعديل يومية معدة — قبل: '+before+' — بعد: '+logSummary(l)+' — '+t('registeredBy')+': '+nameTitle(creator));
  const dual=wasContractor;cancelEditLog();save();renderAll();$('logMsg').textContent=dual?t('logEditedDual'):t('logEdited');return;}
 DB.logs.push({id:nid('log'),equipment_id:e.id,site_id:site,work_date:date,hours,idle_hours:Number($('logIdle').value||0),
  meter_start:meterStart,meter_end:meterEnd,...spec,
  status:$('logStatus').value,notes:$('logNotes').value.trim(),created_by:me.id,created_at:new Date().toISOString(),is_late:isLate,late_reason:isLate?lateReason:'',approval_status:isAutoApprovedRecorder()?'approved':'pending',requires_dual_approval:isContractor(),monitor_approved_by:null,monitor_approved_at:null,supervisor_approved_by:null,supervisor_approved_at:null,daily_rate:e.daily_rate});
 audit((isLate?'تسجيل يومية منسية بتاريخ سابق: ':'تسجيل يومية معدة: ')+e.name+' — '+t('registeredBy')+': '+nameTitle(me)+(isLate?' — '+t('lateReason')+': '+lateReason:''));
 if(isAutoApprovedRecorder()&&meterEnd!=null)e.current_meter=Math.max(Number(e.current_meter||0),meterEnd);logPhotoData='';save();$('logLateReason').value='';renderAll();$('logMsg').textContent=isAutoApprovedRecorder()?t('savedApprovedOwner'):isContractor()?t('savedDualApproval'):t('savedPendingApproval');
};
function shiftPeriod(dir){
 if(reportType==='day')reportAnchor=addDays(reportAnchor,dir);
 else if(reportType==='month')reportAnchor=new Date(reportAnchor.getFullYear(),reportAnchor.getMonth()+dir,1);
 else if(reportType==='custom'){const r=periodRange();const len=Math.round((new Date(r.to)-new Date(r.from))/86400000)+1;customFrom=iso(addDays(new Date(r.from+'T12:00:00'),dir*len));customTo=iso(addDays(new Date(r.to+'T12:00:00'),dir*len));}
 else reportAnchor=addDays(reportAnchor,dir*7);
 renderOwners();renderReport();renderAccount();
}
document.querySelectorAll('#periodCaps button').forEach(b=>b.onclick=()=>{const prev=periodRange();reportType=b.dataset.period;if(reportType==='custom'){customFrom=prev.from;customTo=prev.to;}renderOwners();renderReport();renderAccount();});
$('reportFrom').onchange=e=>{if(e.target.value){customFrom=e.target.value;reportType='custom';renderOwners();renderReport();renderAccount();}};
$('reportTo').onchange=e=>{if(e.target.value){customTo=e.target.value;reportType='custom';renderOwners();renderReport();renderAccount();}};
$('prevWeek').onclick=()=>shiftPeriod(-1);
$('nextWeek').onclick=()=>shiftPeriod(1);
$('thisWeek').onclick=()=>{reportAnchor=new Date();const r=reportType==='custom'?{from:iso(satOf(new Date())),to:iso(addDays(satOf(new Date()),6))}:null;if(r){customFrom=r.from;customTo=r.to;}renderOwners();renderReport();renderAccount();};

// ===== قسم التقارير الأسبوعية المحفوظة: نفس التقرير المطبوع =====
let selectedWeeklyReportId='';
function canWeeklyReports(){return !!me&&me.role!=='supervisor'&&me.role!=='contractor'&&hasPerm('report');}
function reportSummaryText(d=reportData()){
 return [t('weeklyReport')+' — '+periodLabel()+(reportProjectId?' — مشروع: '+selectedReportSiteText(d):''),
  ...d.groups.map(g=>g.owner.name+' ('+t('site')+': '+g.sites.join('، ')+' · شروط الدفع: '+paymentTerms(g.owner)+'): '+money(g.total)+' '+t('sar')+((g.gravel||g.soil)?' · ردود بحص '+money(g.gravel)+' · ردود تراب '+money(g.soil)+' · مادة '+money(g.materialAmount)+' · نقل '+money(g.transportAmount)+' '+t('sar'):'')),
  ...d.materialAccounts.map(x=>'حساب المواد — '+x.name+' — شروط الدفع: '+x.payment_terms+': بحص '+money(x.gravel)+' · تراب '+money(x.soil)+' · قيمة المادة '+money(x.materialAmount)+' '+t('sar')),
  ...d.transportAccounts.map(x=>'حساب النقل — '+(x.type==='equipment_owner'?'صاحب المعدات '+x.name:'غيره '+x.name)+' — شروط الدفع: '+x.payment_terms+': بحص '+money(x.gravel)+' · تراب '+money(x.soil)+' · قيمة النقل '+money(x.transportAmount)+' '+t('sar')),
  ...weeklyEntriesInRange(periodRange()).filter(x=>x.logs_count>0||x.subtotal!==0).map(weeklyEntryText),
  t('grand')+': '+money(d.grand)+' '+t('sar')].join('\n');
}
function hashText(str){let h=5381;for(let i=0;i<str.length;i++)h=((h<<5)+h+str.charCodeAt(i))>>>0;return h.toString(16)+'-'+str.length;}
function weeklyReportSnapshot(){
 if(reportType!=='week')return null;
 const d=reportData(),r=periodRange(),html=reportHTML(),rows=excelRows(),summary=reportSummaryText(d);
 return {id:'weekly-report-'+r.from+'-'+(reportProjectId||'all'),week_start:r.from,week_end:r.to,project_id:reportProjectId||'',project_name:reportProjectId?(siteById(reportProjectId)?.name||''):'كل المشاريع',title:'التقرير الأسبوعي لليوميات — '+r.from+' ← '+r.to+(reportProjectId?' — '+(siteById(reportProjectId)?.name||''):' — كل المشاريع'),html,excel_rows:rows,summary,grand_total:Number(d.grand.toFixed(2)),logs_count:d.logsCount,content_hash:hashText(html+JSON.stringify(rows)+summary)};
}
function saveWeeklyReportSnapshot(reason='manual'){
 if(!canWeeklyReports()||reportType!=='week')return false;
 const snap=weeklyReportSnapshot();if(!snap)return false;
 if(reason==='auto'&&snap.logs_count===0)return false;
 const existing=(DB.weeklyReports||[]).find(x=>x.id===snap.id);
 if(existing&&existing.content_hash===snap.content_hash)return true;
 const now=new Date().toISOString();
 const record={...snap,version:Number(existing?.version||0)+1,created_at:existing?.created_at||now,updated_at:now,saved_by:nameTitle(me),save_reason:reason};
 DB.weeklyReports=existing?DB.weeklyReports.map(x=>x.id===snap.id?record:x):[...(DB.weeklyReports||[]),record];
 selectedWeeklyReportId=snap.id;
 audit('حفظ التقرير الأسبوعي في قسم التقارير الأسبوعية: '+snap.week_start+' ← '+snap.week_end+' — '+snap.project_name);
 save();renderWeeklyReports();
 if($('reportMsg')&&reason!=='auto')$('reportMsg').textContent='اتحفظ نفس التقرير في قسم التقارير الأسبوعية';
 return true;
}
function sanitizeReportHTML(html){
 const doc=new DOMParser().parseFromString(String(html||''),'text/html');
 doc.querySelectorAll('script,iframe,object,embed,link,meta,form,base').forEach(e=>e.remove());
 doc.querySelectorAll('*').forEach(e=>{[...e.attributes].forEach(a=>{const n=a.name.toLowerCase(),v=String(a.value||'').trim().toLowerCase();if(n.startsWith('on')||((n==='href'||n==='src')&&v.startsWith('javascript:')))e.removeAttribute(a.name);});});
 return doc.body.innerHTML;
}
function selectedWeeklyReport(){return (DB.weeklyReports||[]).find(x=>x.id===selectedWeeklyReportId)||null;}
function renderWeeklyReports(){
 const list=$('weeklyReportsList');if(!list)return;
 const projectSel=$('weeklyReportProject'),keep=projectSel.value;
 const projectNames=[...new Map([...DB.sites.map(x=>[x.id,x.name]),...(DB.weeklyReports||[]).filter(x=>x.project_id).map(x=>[x.project_id,x.project_name])]).entries()];
 projectSel.innerHTML='<option value="">كل المشاريع</option>'+projectNames.map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('');
 projectSel.value=projectNames.some(([id])=>id===keep)?keep:'';
 const q=($('weeklyReportSearch').value||'').trim(),pid=projectSel.value;
 const rows=[...(DB.weeklyReports||[])].filter(x=>(!pid||x.project_id===pid)&&(!q||JSON.stringify([x.week_start,x.week_end,x.project_name,x.title]).includes(q)))
  .sort((a,b)=>b.week_start.localeCompare(a.week_start)||String(a.project_name).localeCompare(String(b.project_name)));
 if(!rows.some(x=>x.id===selectedWeeklyReportId))selectedWeeklyReportId=rows[0]?.id||'';
 list.innerHTML=rows.map(x=>`<div><strong>${esc(x.title||('التقرير الأسبوعي '+x.week_start))}</strong> <span class="chip">${x.id===selectedWeeklyReportId?'مفتوح':'محفوظ'}</span><br><span class="muted">الأسبوع: ${esc(x.week_start)} ← ${esc(x.week_end)} · المشروع: ${esc(x.project_name||'كل المشاريع')} · ${money(x.logs_count||0)} يومية · الإجمالي ${money(x.grand_total||0)} ${t('sar')}<br>آخر حفظ: ${esc(String(x.updated_at||'').slice(0,16).replace('T',' '))}${x.saved_by?' بواسطة '+esc(x.saved_by):''} · نسخة ${money(x.version||1)}</span><div class="row" style="margin-top:6px"><button class="secondary" data-open-weekly-report="${esc(x.id)}">فتح التقرير المحفوظ</button></div></div>`).join('')||'<div class="empty-state">لا توجد تقارير أسبوعية محفوظة بعد. افتح التقرير الأسبوعي واطبعه أو احفظه، وهيظهر هنا.</div>';
 document.querySelectorAll('[data-open-weekly-report]').forEach(b=>b.onclick=()=>{selectedWeeklyReportId=b.dataset.openWeeklyReport;renderWeeklyReports();$('weeklyReportDetail').scrollIntoView({behavior:'smooth',block:'start'});});
 const rec=selectedWeeklyReport();
 $('weeklyReportDetail').classList.toggle('hidden',!rec);
 if(rec){$('weeklyReportArea').innerHTML=sanitizeReportHTML(rec.html);$('weeklyReportDelete').classList.toggle('hidden',!isOwner());}
}
function excelRows(){
 const d=reportData(),rows=[
  ...(companyLogo?[{style:'logo',merge:true,text:''},{style:'logo',merge:true,text:''},{style:'logo',merge:true,text:''}]:[]),
  {style:'title',merge:true,text:t('company')},
  {style:'sub',merge:true,text:`${t('weeklyReport')} — ${periodLabel()}${reportProjectId?' — مشروع: '+selectedReportSiteText(d):''}`},
  {style:'header',cells:[t('equipment'),t('site'),t('workHours'),t('days'),t('idleHours'),'ردود بحص','ردود تراب','الردود: مادة / نقل',t('rate'),'المستحق لصاحب المعدة ('+t('sar')+')']}];
 const add=(title,groups,total)=>{if(!groups.length)return;rows.push({style:'section',merge:true,text:title});
  groups.forEach(g=>{rows.push({style:'owner',merge:true,text:g.owner.name+' — شروط الدفع: '+paymentTerms(g.owner)});
   g.eqs.forEach(x=>rows.push({style:'data',cells:[x.eq.name+(x.logs>1?' ×'+x.logs:''),x.sites.join('، ')+' · '+[...x.materialAccounts.map(a=>'مورد: '+a.name),...x.transportAccounts.map(a=>'نقل: '+(a.type==='equipment_owner'?'صاحب المعدات ('+a.name+')':'غيره ('+a.name+')'))].join(' · '),x.hours,Number(x.days.toFixed(3)),x.idle,x.gravel,x.soil,Number(x.materialAmount.toFixed(2))+' / '+Number(x.transportAmount.toFixed(2)),effectiveRates({},x.eq).daily,Number(x.amount.toFixed(2))]}));
   rows.push({style:'subtotal',cells:[t('ownerTotal')+' '+g.owner.name,g.sites.join('، '),g.hours,Number((g.hours/8).toFixed(3)),g.idle,g.gravel,g.soil,Number(g.materialAmount.toFixed(2))+' / '+Number(g.transportAmount.toFixed(2)),'',Number(g.total.toFixed(2))]});});
  rows.push({style:'sectionTotal',cells:[t('sectionTotal'),'','','','','','','','',Number(total.toFixed(2))]});};
 add(t('mainSection'),d.main,d.mainTotal);add(t('separateSection'),d.sep,d.sepTotal);
 if(d.materialAccounts.length){rows.push({style:'section',merge:true,text:'حساب المواد حسب المورد'});d.materialAccounts.forEach(x=>rows.push({style:'data',cells:[x.name+' — شروط الدفع: '+x.payment_terms,x.logs+' يومية','','','',x.gravel,x.soil,Number(x.materialAmount.toFixed(2)),'',Number(x.materialAmount.toFixed(2))]}));}
 if(d.transportAccounts.length){rows.push({style:'section',merge:true,text:'حساب النقل حسب الناقل'});d.transportAccounts.forEach(x=>rows.push({style:'data',cells:[(x.type==='equipment_owner'?'صاحب المعدات — ':'غيره — ')+x.name+' — شروط الدفع: '+x.payment_terms,x.logs+' يومية','','','',x.gravel,x.soil,Number(x.transportAmount.toFixed(2)),'',Number(x.transportAmount.toFixed(2))]}));}
 const entries=weeklyEntriesInRange(periodRange()).filter(x=>x.logs_count>0||x.subtotal!==0);if(entries.length){rows.push({style:'section',merge:true,text:'القيود الأسبوعية التلقائية لمستخلصات الموردين / أصحاب المعدات'});entries.forEach(x=>rows.push({style:'data',cells:[x.supplier_name,x.week_start+' ← '+x.week_end+' — شروط الدفع: '+x.payment_terms+' — '+weeklyEntryStatus(x),x.logs_count,x.hours,'',x.gravel_trips,x.soil_trips,Number(x.material_amount.toFixed(2))+' / '+Number(x.transport_amount.toFixed(2)),'',Number(x.total_amount.toFixed(2))]}));}
 rows.push({style:'data',cells:['مواد موردين آخرين + نقل آخرين','','','','','','','',Number((d.externalMaterialAmount+d.externalTransportAmount).toFixed(2)),'',Number((d.externalMaterialAmount+d.externalTransportAmount).toFixed(2)) ]});
 rows.push({style:'grand',cells:[t('grand'),'','','','','','','','',Number(d.grand.toFixed(2))]});
 rows.push({style:'data',cells:[t('prepared'),'','','','','',t('approvedBy'),'']});
 return rows;
}
$('exportXlsx').onclick=()=>{saveWeeklyReportSnapshot('excel');const r=periodRange();ReportExport.xlsx('equipment-report-'+r.from+'_'+r.to+'.xlsx',t('weeklyReport'),[30,28,14,12,14,14,14,16,14,18],excelRows(),companyLogo?{dataUrl:companyLogo,width:companyLogoDims?.w,height:companyLogoDims?.h}:null);$('reportMsg').textContent=t('saved');};
$('exportPdf').onclick=()=>{saveWeeklyReportSnapshot('pdf');ReportExport.pdfOrPrint('reportCard');};
$('printReport').onclick=()=>{saveWeeklyReportSnapshot('print');ReportExport.pdfOrPrint('reportCard');};
$('copySummary').onclick=async()=>{
 saveWeeklyReportSnapshot('copy');
 try{await navigator.clipboard.writeText(reportSummaryText());}catch(e){}
 $('reportMsg').textContent=t('copied');
};
$('saveWeeklyReport').onclick=()=>{if(reportType!=='week'){$('reportMsg').textContent='اختر فترة الأسبوع الأول عشان يتحفظ في التقارير الأسبوعية';return;}saveWeeklyReportSnapshot('manual');};
$('openWeeklyReports').onclick=()=>{renderWeeklyReports();showTab('weeklyReports');};
$('weeklyReportSearch').oninput=renderWeeklyReports;
$('weeklyReportProject').onchange=renderWeeklyReports;
$('weeklyReportExcel').onclick=()=>{const r=selectedWeeklyReport();if(!r)return;ReportExport.xlsx('weekly-report-'+r.week_start+'_'+r.week_end+'.xlsx','التقرير الأسبوعي',[30,28,14,12,14,14,14,16,14,18],r.excel_rows||[],companyLogo?{dataUrl:companyLogo,width:companyLogoDims?.w,height:companyLogoDims?.h}:null);$('weeklyReportsMsg').textContent=t('saved');};
$('weeklyReportPdf').onclick=()=>{if(selectedWeeklyReport())ReportExport.pdfOrPrint('weeklyReportsCard');};
$('weeklyReportPrint').onclick=()=>{if(selectedWeeklyReport())ReportExport.pdfOrPrint('weeklyReportsCard');};
$('weeklyReportCopy').onclick=async()=>{const r=selectedWeeklyReport();if(!r)return;try{await navigator.clipboard.writeText(r.summary||'');}catch(e){}$('weeklyReportsMsg').textContent=t('copied');};
$('weeklyReportDelete').onclick=()=>{const r=selectedWeeklyReport();if(!r||!isOwner())return;if(!confirm('حذف التقرير الأسبوعي المحفوظ '+r.week_start+' ← '+r.week_end+'؟'))return;DB.weeklyReports=DB.weeklyReports.filter(x=>x.id!==r.id);selectedWeeklyReportId='';audit('حذف تقرير أسبوعي محفوظ: '+r.week_start+' ← '+r.week_end);save();renderWeeklyReports();};

function shiftStatement(dir){
 if(stmtType==='day')stmtAnchor=addDays(stmtAnchor,dir);
 else if(stmtType==='month')stmtAnchor=new Date(stmtAnchor.getFullYear(),stmtAnchor.getMonth()+dir,1);
 else if(stmtType==='custom'){const r=statementRange();const len=Math.round((new Date(r.to)-new Date(r.from))/86400000)+1;stmtCustomFrom=iso(addDays(new Date(r.from+'T12:00:00'),dir*len));stmtCustomTo=iso(addDays(new Date(r.to+'T12:00:00'),dir*len));}
 else stmtAnchor=addDays(stmtAnchor,dir*7);
 renderStatement();
}
$('stmtOwner').onchange=e=>{if(!isContractor())stmtOwnerId=e.target.value;renderStatement();};
$('reportProject').onchange=e=>{reportProjectId=e.target.value;renderReport();};
$('stmtProject').onchange=e=>{stmtProjectId=e.target.value;renderStatement();};
document.querySelectorAll('#stmtPeriodCaps button').forEach(b=>b.onclick=()=>{const prev=statementRange();stmtType=b.dataset.speriod;if(stmtType==='custom'){stmtCustomFrom=prev.from;stmtCustomTo=prev.to;}renderStatement();});
$('stmtFrom').onchange=e=>{if(e.target.value){stmtCustomFrom=e.target.value;stmtType='custom';renderStatement();}};
$('stmtTo').onchange=e=>{if(e.target.value){stmtCustomTo=e.target.value;stmtType='custom';renderStatement();}};
$('stmtPrev').onclick=()=>shiftStatement(-1);
$('stmtNext').onclick=()=>shiftStatement(1);
$('stmtCurrent').onclick=()=>{stmtAnchor=new Date();if(stmtType==='custom'){stmtCustomFrom=iso(satOf(new Date()));stmtCustomTo=iso(addDays(satOf(new Date()),6));}renderStatement();};
['pcProject','pcOwnership','pcFrom','pcTo'].forEach(id=>$(id).onchange=renderProjectCost);
$('pcExcel').onclick=()=>{const rows=[{style:'title',merge:true,text:t('company')},{style:'sub',merge:true,text:'تقرير تكلفة المشاريع — '+$('pcFrom').value+' ← '+$('pcTo').value},{style:'header',cells:['المشروع','الساعات','ملك الشركة','مستأجرة','الإجمالي']}];projectCostData().forEach(x=>rows.push({style:'data',cells:[siteCountText({id:x.site.id,name:x.site.name,count:x.logsCount}),x.hours,Number(x.company.toFixed(2)),Number(x.rented.toFixed(2)),Number(x.total.toFixed(2))]}));ReportExport.xlsx('project-cost.xlsx','تقرير تكلفة المشاريع',[30,14,18,18,18],rows,companyLogo?{dataUrl:companyLogo,width:companyLogoDims?.w,height:companyLogoDims?.h}:null);};
$('pcPdf').onclick=()=>ReportExport.pdfOrPrint('projectCostCard');
$('stmtExportXlsx').onclick=()=>{if(!hasPerm('statement')||!canSeeMoney())return;const d=statementData(),r=d.range;ReportExport.xlsx('account-statement-'+r.from+'_'+r.to+'.xlsx',t('statement'),[16,30,24,12,12,12,14,14,16,16,20],statementExcelRows(),companyLogo?{dataUrl:companyLogo,width:companyLogoDims?.w,height:companyLogoDims?.h}:null);$('stmtMsg').textContent=t('saved');};
$('stmtExportPdf').onclick=()=>{if(hasPerm('statement'))ReportExport.pdfOrPrint('stmtCard');};
$('stmtPrint').onclick=()=>{if(hasPerm('statement'))ReportExport.pdfOrPrint('stmtCard');};
$('stmtCopy').onclick=async()=>{
 if(!hasPerm('statement')||!canSeeMoney())return;
 const d=statementData(),txt=[t('statement')+' — '+(d.owner?.name||'')+' — شروط الدفع: '+paymentTerms(d.owner)+' — '+statementLabel()+(stmtProjectId?' — مشروع: '+(siteById(stmtProjectId)?.name||''):''),
  ...d.rows.map(x=>x.date+' · '+x.equipment+(x.count>1?' ×'+x.count:'')+' · '+t('site')+': '+x.site+' · '+money(x.hours)+' '+t('hours')+' ('+money(x.days)+' '+t('days')+')'+((x.gravel||x.soil)?' · ردود بحص '+money(x.gravel)+' · ردود تراب '+money(x.soil)+' · مورد المواد: '+x.supplier.name+' · النقل: '+(x.transporter.type==='equipment_owner'?'صاحب المعدات ('+x.transporter.name+')':'غيره ('+x.transporter.name+')')+' · مادة '+money(x.materialAmount)+' · نقل '+money(x.transportAmount)+' '+t('sar'):'')+' · '+t('rate')+' '+money(x.rate)+' · '+money(x.amount)+' '+t('sar')),
  ...d.materialAccounts.map(x=>'حساب المواد باسم المورد '+x.name+' — شروط الدفع: '+x.payment_terms+': بحص '+money(x.gravel)+' · تراب '+money(x.soil)+' · قيمة المادة '+money(x.materialAmount)+' '+t('sar')),
  ...d.transportAccounts.map(x=>'حساب النقل '+(x.type==='equipment_owner'?'صاحب المعدات ':'غيره ')+x.name+' — شروط الدفع: '+x.payment_terms+': بحص '+money(x.gravel)+' · تراب '+money(x.soil)+' · قيمة النقل '+money(x.transportAmount)+' '+t('sar')),
  ...(d.owner?weeklyEntriesInRange(d.range,d.owner.id).map(weeklyEntryText):[]),
  'مواد وردها لمعدات أخرى: '+money(d.materialCredit)+' '+t('sar'),'نقل لمعدات أخرى: '+money(d.transportCredit)+' '+t('sar'),'الإجمالي: '+money(d.total)+' '+t('sar')].join('\n');
 try{await navigator.clipboard.writeText(txt);}catch(e){}
 $('stmtMsg').textContent=t('copied');
};

$('addVehicleBtn').onclick=()=>{
 const name=$('newVehicleName').value.trim();if(!name){$('vehicleMsg').textContent=t('fillRequired');return;}
 DB.vehicles.push({id:nid('veh'),name,plate:$('newVehiclePlate').value.trim(),type:$('newVehicleType').value});
 audit('إضافة سيارة/معدة شركة: '+name);save();$('newVehicleName').value='';$('newVehiclePlate').value='';$('vehicleMsg').textContent=t('saved');renderAll();
};
$('addDriverBtn').onclick=()=>{
 const name=$('newDriverName').value.trim(),salary=Number($('newDriverSalary').value||0);
 if(!name||!$('newDriverVehicle').value){$('driverMsg').textContent=t('fillRequired');return;}
 DB.drivers.push({id:nid('drv'),name,vehicle_id:$('newDriverVehicle').value,salary});
 audit('إضافة سواق شركة: '+name);save();$('newDriverName').value='';$('newDriverSalary').value='';$('driverMsg').textContent=t('saved');renderAll();
};
$('addDrvLogBtn').onclick=()=>{
 if(me.role!=='supervisor'||!hasPerm('drivers')){$('drvLogMsg').textContent=t('siteOnly');return;}
 const d=driverById($('drvLogDriver').value),trips=Number($('drvLogTrips').value||0),hours=Number($('drvLogHours').value||0),date=$('drvLogDate').value;
 if(!d||!date){$('drvLogMsg').textContent=t('fillRequired');return;}
 if(!(trips>0)&&!(hours>0)){$('drvLogMsg').textContent=t('tripsOrHours');return;}
 if(hours>24){$('drvLogMsg').textContent=t('fillRequired');return;}
 DB.driverLogs.push({id:nid('dl'),driver_id:d.id,vehicle_id:d.vehicle_id,site_id:me.site_id,work_date:date,trips,hours,notes:$('drvLogNotes').value.trim(),created_by:me.id,approval_status:'pending'});
 audit('تسجيل شغل سواق: '+d.name+' — '+t('registeredBy')+': '+nameTitle(me));save();$('drvLogTrips').value='';$('drvLogHours').value='';$('drvLogNotes').value='';$('drvLogMsg').textContent=t('saved');renderAll();
};
$('addVioBtn').onclick=()=>{
 if(!granted('drivers'))return;
 const d=driverById($('vioDriver').value),amount=Number($('vioAmount').value),date=$('vioDate').value;
 if(!d||!date||!(amount>0)){$('vioMsg').textContent=t('fillRequired');return;}
 DB.violations.push({id:nid('vio'),driver_id:d.id,vehicle_id:d.vehicle_id,work_date:date,type:$('vioType').value,amount,driver_fault:$('vioFault').value==='1',notes:$('vioNotes').value.trim(),created_by:me.id});
 audit('تسجيل مخالفة سواق: '+d.name+' '+money(amount)+' '+t('sar'));save();$('vioAmount').value='';$('vioNotes').value='';$('vioMsg').textContent=t('saved');renderAll();
};
document.querySelectorAll('#drvPeriodCaps button').forEach(b=>b.onclick=()=>{const prev=drvPeriodRange();drvReportType=b.dataset.dperiod;if(drvReportType==='custom'){drvCustomFrom=prev.from;drvCustomTo=prev.to;}renderDrivers();});
$('drvReportFrom').onchange=e=>{if(e.target.value){drvCustomFrom=e.target.value;drvReportType='custom';renderDrivers();}};
$('drvReportTo').onchange=e=>{if(e.target.value){drvCustomTo=e.target.value;drvReportType='custom';renderDrivers();}};
$('drvPrev').onclick=()=>shiftDrvPeriod(-1);
$('drvNext').onclick=()=>shiftDrvPeriod(1);
$('drvCurrent').onclick=()=>{drvAnchor=new Date();if(drvReportType==='custom'){drvCustomFrom=iso(satOf(new Date()));drvCustomTo=iso(addDays(satOf(new Date()),6));}renderDrivers();};
$('drvExportXlsx').onclick=()=>{if(!hasPerm('drivers'))return;const r=drvPeriodRange();ReportExport.xlsx('drivers-report-'+r.from+'_'+r.to+'.xlsx',t('driversReport'),[26,26,24,12,12,12,18,16,18],driversExcelRows(),companyLogo?{dataUrl:companyLogo,width:companyLogoDims?.w,height:companyLogoDims?.h}:null);$('drvReportMsg').textContent=t('saved');};
$('drvExportPdf').onclick=()=>{if(hasPerm('drivers'))ReportExport.pdfOrPrint('drvReportCard');};
$('drvPrint').onclick=()=>{if(hasPerm('drivers'))ReportExport.pdfOrPrint('drvReportCard');};
$('drvCopy').onclick=async()=>{if(!hasPerm('drivers'))return;
 const d=driverReportData(),txt=[t('driversReport')+' — '+drvPeriodLabel(),
  ...d.rows.map(x=>x.driver.name+' ('+(x.vehicle?.name||'—')+'): '+money(x.trips)+' '+t('trips')+' · '+money(x.hours)+' '+t('hours')+' · '+t('deducted')+' '+money(x.deducted)+' '+t('sar')+' · '+t('netSalary')+' '+money(x.net)+' '+t('sar')),
  t('grand')+': '+money(d.trips)+' '+t('trips')+' · '+money(d.hours)+' '+t('hours')+' · '+t('netSalary')+' '+money(d.net)+' '+t('sar')].join('\n');
 try{await navigator.clipboard.writeText(txt);}catch(e){}
 $('drvReportMsg').textContent=t('copied');
};

$('permUser').onchange=renderAccount;
$('newUserJobTitle').onchange=()=>syncJobTitleCustom('newUserJobTitle','newUserJobTitleCustomWrap');
$('editTitleUser').onchange=()=>{const u=userById($('editTitleUser').value);$('editJobTitle').innerHTML=jobTitleOptions(u?.job_title);$('editJobTitleCustom').value=u&&u.job_title&&!JOB_TITLES.includes(u.job_title)?u.job_title:'';syncJobTitleCustom('editJobTitle','editJobTitleCustomWrap');};
$('editJobTitle').onchange=()=>syncJobTitleCustom('editJobTitle','editJobTitleCustomWrap');
$('saveJobTitleBtn').onclick=()=>{
 if(!isOwner())return;const u=userById($('editTitleUser').value);if(!u)return;
 u.job_title=resolveJobTitle('editJobTitle','editJobTitleCustom');
 audit('تعديل مسمى حساب: '+nameTitle(u));save();$('editJobTitleMsg').textContent=t('saved');renderAll();
};
$('savePermBtn').onclick=()=>{
 if(!canManagePermissions())return;const u=userById($('permUser').value);if(!u)return;
 u.permissions=[...new Set([...document.querySelectorAll('[data-perm]:checked')].map(c=>c.dataset.perm).concat(u.role==='accountant'?['statement']:[]))];
 audit('منح صلاحيات: '+u.name+' ← '+(u.permissions.join(', ')||'لا شيء'));save();$('permMsg').textContent=t('saved');renderAll();
};
$('logoFile').onchange=()=>{
 const f=$('logoFile').files&&$('logoFile').files[0];$('logoFile').value='';
 if(!f||!isOwner())return;
 const url=URL.createObjectURL(f),img=new Image();
 img.onload=()=>{
  try{
   const scale=Math.min(1,512/Math.max(img.naturalWidth,img.naturalHeight));
   const w=Math.max(1,Math.round(img.naturalWidth*scale)),h=Math.max(1,Math.round(img.naturalHeight*scale));
   const c=document.createElement('canvas');c.width=w;c.height=h;
   c.getContext('2d').drawImage(img,0,0,w,h);
   let data=c.toDataURL('image/png');
   if(data.length>900000){const c2=document.createElement('canvas');c2.width=Math.round(w/2);c2.height=Math.round(h/2);c2.getContext('2d').drawImage(c,0,0,c2.width,c2.height);data=c2.toDataURL('image/png');}
   companyLogo=data;companyLogoDims={w,h};audit('رفع شعار الشركة');save();renderAll();$('logoMsg').textContent=t('logoSaved');
  }catch(e){$('logoMsg').textContent=t('logoBad');}
  URL.revokeObjectURL(url);
 };
 img.onerror=()=>{URL.revokeObjectURL(url);$('logoMsg').textContent=t('logoBad');};
 img.src=url;
};
$('removeLogoBtn').onclick=()=>{
 if(!isOwner())return;
 companyLogo='';companyLogoDims=null;
 audit('إزالة شعار الشركة');save();renderAll();$('logoMsg').textContent=t('logoRemoved');
};
$('saveTripPricesBtn').onclick=()=>{if(!(isOwner()||(isAccountant()&&hasPerm('owners'))))return;gravelTripPriceDefault=Math.max(0,Number($('setGravelPrice').value||0));soilTripPriceDefault=Math.max(0,Number($('setSoilPrice').value||0));audit('تعديل أسعار ردود البحص والتراب: '+gravelTripPriceDefault+' / '+soilTripPriceDefault);save();$('tripPriceMsg').textContent=t('saved');renderAll();};
$('assignUser').onchange=renderAccount;
$('saveSiteAssignBtn').onclick=()=>{if(!isOwner())return;const u=userById($('assignUser').value);if(!u)return;u.site_ids=[...document.querySelectorAll('[data-assign-site]:checked')].map(c=>c.dataset.assignSite);u.site_id=u.site_ids[0]||null;audit('ربط مراقب بالمشاريع/المواقع: '+nameTitle(u));save();$('siteAssignMsg').textContent=t('saved');renderAll();};
$('backupBtn').onclick=()=>ReportExport.saveText('equipment-backup.json','application/json',JSON.stringify({...DB,company_logo:companyLogo||null},null,2));

$('addSiteBtn').onclick=()=>{if(!isOwner())return;const name=$('newSiteName').value.trim();if(!name){$('siteMsg').textContent=t('fillRequired');return;}DB.sites.push({id:nid('site'),name});audit('إضافة موقع عمل: '+name);save();$('newSiteName').value='';$('siteMsg').textContent=t('saved');renderAll();};
$('createUserBtn').onclick=async()=>{
 if(!isOwner()||!sb)return;
 const body={action:'create',full_name:$('newUserName').value.trim(),job_title:resolveJobTitle('newUserJobTitle','newUserJobTitleCustom'),national_id:$('newUserNationalId').value.trim(),pin:$('newUserPin').value.trim(),role:$('newUserRole').value,site_id:$('newUserSite').value||null,owner_id:$('newUserOwner').value||null};
 if(!body.full_name||!/^[12]\d{9}$/.test(body.national_id)||!/^[A-Za-z0-9!@#$%^&*._+\-]{6,20}$/.test(body.pin)){$('createUserMsg').textContent='راجع الاسم ورقم الهوية وكلمة المرور (6–20 حرفًا/رقمًا: حروف إنجليزية وأرقام ورموز آمنة)';return;}
 if(body.role==='supervisor'&&!body.site_id){$('createUserMsg').textContent='أضف موقع عمل الأول ثم اختره للمراقب';return;}
 if(body.role==='contractor'&&!body.owner_id){$('createUserMsg').textContent='أضف صاحب معدات الأول ثم اختره للمقاول';return;} if(body.role==='accountant'){body.site_id=null;body.owner_id=null;if(!body.job_title)body.job_title='محاسب';}
 $('createUserMsg').textContent='جاري إنشاء الحساب…';
 const {data,error}=await sb.functions.invoke('create-user',{body});
 if(error||data?.error){$('createUserMsg').textContent='ما اتعملش الحساب: '+await functionError(error,data);return;}
 $('createUserMsg').textContent='تم إنشاء الحساب. سلّم كلمة المرور المؤقتة لصاحبه مباشرة.';
 if(pendingCreateRequestId){await sb.rpc('process_account_request',{p_id:pendingCreateRequestId,p_status:'approved'});pendingCreateRequestId=null;await loadAccountRequests();}
 $('newUserName').value='';$('newUserJobTitle').value='';$('newUserJobTitleCustom').value='';syncJobTitleCustom('newUserJobTitle','newUserJobTitleCustomWrap');$('newUserNationalId').value='';$('newUserPin').value='';
 const myId=me.id;await loadState();me=DB.users.find(u=>u.id===myId)||me;renderAll();
};
$('resetPinUser').onchange=()=>{syncResetTarget();$('resetPinMsg').textContent='';};
$('resetPinBtn').onclick=async()=>{
 if(!isOwner()||!sb)return;
 const target=resetTargetUser();
 const body={action:'reset_pin',user_id:target?.id||'',pin:$('resetPinValue').value.trim()};
 if(!target||!/^[A-Za-z0-9!@#$%^&*._+\-]{6,20}$/.test(body.pin)){$('resetPinMsg').textContent='اختر الحساب واكتب كلمة مرور من 6–20 حرفًا/رقمًا';return;}
 if(!confirm(`تأكيد إعادة تعيين كلمة مرور: ${nameTitle(target)}؟`))return;
 const btn=$('resetPinBtn');btn.disabled=true;$('resetPinMsg').textContent=`جاري تعديل كلمة مرور: ${nameTitle(target)}…`;
 try{
  const {data,error}=await sb.functions.invoke('create-user',{body});
  if(error||data?.error||!data?.ok||data.user_id!==target.id){
   $('resetPinMsg').textContent=`ما اتغيرتش كلمة مرور ${nameTitle(target)}: `+(error||data?.error?await functionError(error,data):'السيرفر ما أكدش تعديل الحساب المختار');
   return;
  }
  $('resetPinValue').value='';
  $('resetPinMsg').textContent=`تم تعديل كلمة مرور ${data.name||target.name}${data.job_title?' — '+data.job_title:''} فعليًا. سلّم كلمة المرور الجديدة لصاحبها مباشرة.`;
  if(pendingResetRequestId){await sb.rpc('process_account_request',{p_id:pendingResetRequestId,p_status:'done'});pendingResetRequestId=null;await loadAccountRequests();renderAccountRequests();}
 }finally{btn.disabled=false;syncResetTarget();}
};
// Restore existing session on reload
(async()=>{if(!sb)return;const {data}=await sb.auth.getSession();if(!data.session)return;try{const p=await loadState();const u=DB.users.find(x=>x.id===p.id);if(u)loginAs(u);}catch(e){console.error(e);}})();
if('serviceWorker' in navigator){navigator.serviceWorker.register('sw.js').catch(()=>{});}
setInterval(()=>{if(me)renderHome();},30000);
applyLang();
window.__eqTest={get DB(){return DB;},loginAs,displayTitle,nameTitle,JOB_TITLES,reportData,reportHTML,siteLogCounts,siteCountText,materialSupplier,materialTransporter,materialAccountRows,visibleOwners,visibleEquipment,visibleLogs,contractorWeekRange,renderContractorWeek,canApproveLate,isDualLog,isAutoApprovedRecorder,canEditLog,startEditLog,isSystemAdmin,pendingEditInfo,approvalSlot,canApproveLog,dualInfo,setContractorWeek:d=>{contractorWeekStart=satOf(d);renderContractorWeek();},hasPerm,isAccountant,canSeeMoney,mySiteIds,logCalc,canLateOver48,lateOver48Blocked,setReportProject:id=>{reportProjectId=id||'';renderReport();},setStatementProject:id=>{stmtProjectId=id||'';renderStatement();},excelRows,statementData,periodRange,periodLabel,setWeek:d=>{weekStart=satOf(d);},setPeriod:(type,from,to,anchor)=>{reportType=type;if(from)customFrom=from;if(to)customTo=to;if(anchor)reportAnchor=anchor;renderOwners();renderReport();renderAccount();},get reportType(){return reportType;},get logo(){return companyLogo;},setLogo:(d,w,h)=>{companyLogo=d||'';companyLogoDims=w&&h?{w,h}:null;applyLogo();if(me){renderReport();renderDrivers();}},statementData,statementExcelRows,statementRange,renderStatement,paymentTerms,overtimeRateFor,computeWeeklyEntry,weeklyEntriesInRange,canWeeklyReports,saveWeeklyReportSnapshot,renderWeeklyReports,reportSummaryText,setStatement:(type,from,to,anchor,ownerId)=>{stmtType=type;if(from)stmtCustomFrom=from;if(to)stmtCustomTo=to;if(anchor)stmtAnchor=anchor;if(ownerId&&!isContractor())stmtOwnerId=ownerId;renderStatement();},driverReportData,driversExcelRows,drvPeriodRange,setDrvPeriod:(type,from,to,anchor)=>{drvReportType=type;if(from)drvCustomFrom=from;if(to)drvCustomTo=to;if(anchor)drvAnchor=anchor;renderDrivers();}};
})();

/* زر إظهار/إخفاء كلمة المرور (عين) لكل حقول كلمة المرور، بما فيها الديناميكية */
(function(){
'use strict';
var EYE='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
var EYE_OFF='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 3l18 18"/><path d="M10.6 5.1A9.8 9.8 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.9 3.7M6.6 6.9C3.4 8.8 2 12 2 12s3.5 7 10 7c1.5 0 2.9-.4 4.1-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
function labels(shown){
 var en=(document.documentElement.lang||'ar').toLowerCase().indexOf('en')===0;
 return en?(shown?'Hide password':'Show password'):(shown?'إخفاء كلمة المرور':'إظهار كلمة المرور');
}
function sync(btn,input){
 var shown=input.type==='text';
 btn.innerHTML=shown?EYE_OFF:EYE;
 btn.setAttribute('aria-label',labels(shown));
 btn.title=labels(shown);
 btn.setAttribute('aria-pressed',shown?'true':'false');
}
function enhance(input){
 if(!input||input.dataset.passwordToggle==='1')return;
 input.dataset.passwordToggle='1';
 if(!input.id)input.id='password-'+Math.random().toString(36).slice(2,9);
 var wrap=document.createElement('span');
 wrap.className='password-field';
 input.parentNode.insertBefore(wrap,input);
 wrap.appendChild(input);
 var btn=document.createElement('button');
 btn.type='button';
 btn.className='password-toggle';
 btn.setAttribute('aria-controls',input.id);
 wrap.appendChild(btn);
 sync(btn,input);
 btn.addEventListener('click',function(ev){
  ev.preventDefault();ev.stopPropagation();
  var value=input.value,start=null,end=null;
  try{start=input.selectionStart;end=input.selectionEnd;}catch(e){}
  input.type=input.type==='password'?'text':'password';
  input.value=value;
  sync(btn,input);
  input.focus({preventScroll:true});
  try{if(start!==null)input.setSelectionRange(start,end);}catch(e){}
 });
}
function scan(root){
 if(!root)return;
 if(root.nodeType===1&&root.matches&&root.matches('input[type="password"],input[data-password-field]'))enhance(root);
 if(root.querySelectorAll)root.querySelectorAll('input[type="password"],input[data-password-field]').forEach(enhance);
}
function refreshLabels(){
 document.querySelectorAll('.password-toggle').forEach(function(btn){
  var input=document.getElementById(btn.getAttribute('aria-controls'));
  if(input)sync(btn,input);
 });
}
scan(document);
new MutationObserver(function(mutations){
 mutations.forEach(function(m){
  if(m.type==='attributes'&&m.attributeName==='lang'){refreshLabels();return;}
  m.addedNodes.forEach(scan);
 });
}).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['lang']});
window.__passwordToggle={scan:function(){scan(document);},refreshLabels:refreshLabels};
})();

