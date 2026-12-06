/**
 * 麥味登雲林台西店 - 線上團購訂購單 Google Apps Script 接收與讀取程式 (Code.gs)
 * 
 * 綁定雲端訂購單試算表：
 * https://docs.google.com/spreadsheets/d/1tNdStwNYOb8XlmC8g2sCsEObXuQX04PZgNeqML0vt8w/edit?usp=sharing
 * 
 * 使用與部署步驟：
 * 1. 開啟上述 Google 試算表 -> 點選上方選單「擴充功能」>「Apps Script」。
 * 2. 將此份完整程式碼貼入編輯器並按儲存 (Ctrl + S)。
 * 3. 點擊右上角「部署」>「新增部署」（若更新既有部署，請選「管理部署作業」> 鉛筆圖示 > 版本選「新版本」）：
 *    - 類型選擇：「網頁應用程式」
 *    - 執行身分：「我」
 *    - 誰可以存取：「所有人」
 * 4. 部署完成後，複製產生的「網頁應用程式網址」(https://script.google.com/macros/s/.../exec)，
 *    貼入同資料夾的 web page.md 檔案或網頁右上角的「試算表連動」設定中即可！
 */

var TARGET_SPREADSHEET_ID = "1tNdStwNYOb8XlmC8g2sCsEObXuQX04PZgNeqML0vt8w";

/**
 * 取得目標試算表（優先使用當前綁定試算表，若為獨立腳本則自動開啟指定 ID 試算表）
 */
function getTargetSpreadsheet() {
  try {
    var activeSs = SpreadsheetApp.getActiveSpreadsheet();
    if (activeSs) {
      return activeSs;
    }
  } catch (e) {
    // 忽略獨立腳本存取 activeSpreadsheet 的例外，改用 openById
  }
  return SpreadsheetApp.openById(TARGET_SPREADSHEET_ID);
}

/**
 * 處理前端訂購網頁送出的 POST 請求，將訂單資料自動寫入試算表
 */
function doPost(e) {
  // 取得指令碼鎖定，防止多位朋友同時按下訂購時發生資料覆蓋
  var lock = LockService.getScriptLock();
  lock.tryLock(10000); // 最多等待 10 秒

  try {
    // 1. 取得目標試算表與第一個工作表
    var ss = getTargetSpreadsheet();
    var sheet = ss.getSheets()[0];

    // 2. 若試算表為空白，自動建立美化的表頭列
    if (sheet.getLastRow() === 0) {
      var headers = [
        "訂購時間",
        "訂購人姓名/暱稱",
        "用餐方式",
        "桌號/部門分機",
        "訂購品項明細",
        "總份數",
        "應付總金額",
        "整單備註"
      ];
      sheet.appendRow(headers);
      
      // 設定表頭樣式（麥味登經典深綠底白字、粗體、凍結首列）
      var headerRange = sheet.getRange(1, 1, 1, headers.length);
      headerRange
        .setBackground("#005826")
        .setFontColor("#FFFFFF")
        .setFontWeight("bold")
        .setHorizontalAlignment("center");
      sheet.setFrozenRows(1);
    }

    // 3. 解析前端傳來的 JSON 訂單資料
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error("未接收到有效的 POST 訂單資料");
    }
    var data = JSON.parse(e.postData.contents);

    // 4. 整理要寫入的欄位資料
    var timestamp = data.timestamp || Utilities.formatDate(new Date(), "Asia/Taipei", "yyyy/MM/dd HH:mm");
    var name = data.name || "未填寫姓名";
    var diningType = data.diningType || "外帶";
    var tableNumber = data.tableNumber || "-";
    var itemsText = data.itemsText || "";
    var totalQty = Number(data.totalQty) || 1;
    var totalPrice = Number(data.totalPrice) || 0;
    var note = data.note || "";

    // 5. 將新訂單新增至試算表最下方一列
    sheet.appendRow([
      timestamp,
      name,
      diningType,
      tableNumber,
      itemsText,
      totalQty,
      totalPrice,
      note
    ]);

    // 6. 格式化剛新增的這一列（金額加上貨幣格式、自動調整欄寬）
    var lastRow = sheet.getLastRow();
    sheet.getRange(lastRow, 7).setNumberFormat("$#,##0");
    sheet.autoResizeColumns(1, 8);

    // 7. 回傳成功 JSON 訊息
    return createJsonResponse({
      status: "success",
      message: "訂單已成功寫入 Google 試算表",
      row: lastRow
    }, e);

  } catch (error) {
    // 發生錯誤時回傳錯誤訊息
    return createJsonResponse({
      status: "error",
      message: error.toString()
    }, e);
  } finally {
    // 釋放鎖定
    lock.releaseLock();
  }
}

/**
 * 處理瀏覽器直接開啟測試或前端即時讀取雲端訂單列表的 GET 請求
 */
function doGet(e) {
  try {
    // 若前端帶入 ?action=getOrders 參數，則讀取試算表內所有訂單並回傳
    if (e && e.parameter && e.parameter.action === "getOrders") {
      var ss = getTargetSpreadsheet();
      var sheet = ss.getSheets()[0];
      var lastRow = sheet.getLastRow();
      
      // 若只有表頭或完全沒資料，回傳空陣列
      if (lastRow <= 1) {
        return createJsonResponse({ status: "success", orders: [] }, e);
      }
      
      var data = sheet.getRange(2, 1, lastRow - 1, 8).getValues();
      var orders = [];
      
      // 由最新到最舊整理訂單資料
      for (var i = data.length - 1; i >= 0; i--) {
        var row = data[i];
        var timeStr = row[0] instanceof Date 
          ? Utilities.formatDate(row[0], "Asia/Taipei", "yyyy/MM/dd HH:mm") 
          : String(row[0] || "");
          
        orders.push({
          id: "cloud_" + (i + 2),
          timestamp: timeStr,
          name: String(row[1] || ""),
          diningType: String(row[2] || "外帶"),
          tableNumber: String(row[3] || ""),
          itemsText: String(row[4] || ""),
          totalQty: Number(row[5]) || 1,
          totalPrice: Number(row[6]) || 0,
          note: String(row[7] || ""),
          synced: true
        });
      }
      
      return createJsonResponse({
        status: "success",
        orders: orders
      }, e);
    }

    // 預設回應：用於確認 API 是否正常運作
    return createJsonResponse({
      status: "online",
      service: "麥味登雲林台西店 - 線上團購訂購單試算表接收與讀取 API",
      message: "連線正常！請將此網址貼入 web page.md 或訂購單網頁的「試算表連動」設定中。"
    }, e);
  } catch (error) {
    return createJsonResponse({
      status: "error",
      message: error.toString()
    }, e);
  }
}

/**
 * 輔助函式：統一回傳 JSON 或 JSONP 格式的回應（完美解決跨域讀取問題）
 */
function createJsonResponse(payload, e) {
  var jsonStr = JSON.stringify(payload);
  // 若前端透過 JSONP 方式請求，回傳可執行的 JS 函式呼叫
  if (e && e.parameter && e.parameter.callback) {
    return ContentService
      .createTextOutput(e.parameter.callback + "(" + jsonStr + ")")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService
    .createTextOutput(jsonStr)
    .setMimeType(ContentService.MimeType.JSON);
}