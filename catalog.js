'use strict';
const orbitCatalog = [
  {name:'account', alias:['leader'], description:'Сменить аккаунт или ведущего'},
  {name:'model', description:'Выбрать модель для чата'},
  {name:'team',description:'Состав, роли и резервные профили'},
  {name:'persistent',alias:['persistant'],description:'Включить или выключить Persistent',args:'on / off'},
  {name:'goal',description:'Запустить задачу в Persistent',args:'задача'},
  {name:'permissions',alias:['approve'],description:'Переключить автопроверку Codex',args:'auto / manual'},
  {name:'status',description:'Профили, лимиты и расход токенов'},
  {name:'history',alias:['open'],description:'Найти чат Codex или импортировать ChatGPT'},
  {name:'sync',description:'Подгрузить новые ответы из исходного чата Codex'},
  {name:'new',description:'Создать чат'},
  {name:'pause',description:'Приостановить следующие запуски чата'},
  {name:'resume',description:'Снять паузу с чата'},
  {name:'stop',description:'Остановить текущее задание'},
  {name:'copy',description:'Скопировать последний ответ'},
  {name:'commands',alias:['help'],description:'Настроить свои команды'}
];
if(typeof module!=='undefined')module.exports=orbitCatalog;
