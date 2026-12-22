import { CustomQuery } from './CustomQuery.js'
import { DOMParser } from '@xmldom/xmldom'
import * as xpath from 'xpath'
import { JSONPath } from 'jsonpath-plus'
import { setTimeout } from 'node:timers/promises';



export class CustomClient {

    config = {}
    connected = false
    catalogLink = ""
    timestamp = 0
    constructor(config) {
        this.config = config
    }

    async connect() {
        if(this.connected) {
            if(this.config.throttle) {
                const elapsed = Date.now() - this.timestamp
                if(elapsed < this.config.throttle) {
                    await setTimeout(this.config.throttle - elapsed)
                }
            }
            this.timestamp = Date.now()
            return true
        }
        this.timestamp = Date.now()
        const response = await fetch(this.config.connectUrl)
        console.log("Connecting to custom catalog at " + this.config.connectUrl)
        this.connected = true
        return response.ok
    }

    getCatalogLink() {
        return this.catalogLink        
    }

    async query(queryString, startRecord = 1, maximumRecords = 50, getTotalCount = true) {
        var totalRecords = null     
        const customQuery = new CustomQuery(queryString,this.config)
        if(Object.hasOwn(this.config,'catalogLinkUrl')) {
            this.catalogLink = this.config.catalogLinkUrl
            if(customQuery.isCatalogLink) {
                this.catalogLink = this.catalogLink.replace(/[^?]*$/,"") + 
                                    customQuery.queryString.replaceAll("\"","%22")
            } else {
                this.catalogLink += encodeURIComponent(customQuery.queryString)
            }
        }         

        var pageno = Math.ceil(startRecord / maximumRecords)
        var queryUrl = this.config.recordsBaseUrl 
        if(customQuery.isCatalogLink) {
            queryUrl = queryUrl.replace(/[^?]*$/,"") + customQuery.queryString            
        } else {
            queryUrl += encodeURIComponent(customQuery.queryString)
        }
        queryUrl += `&${this.config.pageParam}=${pageno}&${this.config.maxRecsParam}=${maximumRecords}`
        customQuery.isCatalogLink && this.config?.transforms?.catalogToAPI.forEach((transform) => {
            queryUrl = queryUrl.replace(new RegExp(transform.match, transform.flags), transform.replace)
        })
        console.log(queryUrl)
        
        const recordsResponse = await fetch(queryUrl)

        if(!recordsResponse || !recordsResponse.ok) {
            return {numberOfRecords: 0, records: []}
        }        

        var recordsText = await recordsResponse.text()
        var recordsArray = []
        const parser = new DOMParser();      

        var countUrl = this.config.resultCountBaseUrl 
        if(customQuery.isCatalogLink) {
            countUrl = countUrl.replace(/[^?]*$/,"") + customQuery.queryString
        } else {
            countUrl += encodeURIComponent(customQuery.queryString) 
        }
        countUrl += `&${this.config.pageParam}=1&${this.config.maxRecsParam}=1` 
        
        if(this.config.resultFormat == 'json') {
            const countPath = this.config.resultCountField.replace(/^json:/, '')  
            totalRecords = JSONPath({path: countPath, json: JSON.parse(recordsText)})[0]   
        } else {
            if(getTotalCount) {
                const countResponse = await fetch(countUrl)
                const countText = await countResponse.text()
                const countPath = this.config.resultCountField.replace(/^json:/, '')                
                totalRecords = JSONPath({path: countPath, json: JSON.parse(countText)})[0]   
            }
        }

        if(this.config.resultsCap) {
            totalRecords = Math.min(totalRecords, this.config.resultsCap)
        }

        if(Object.hasOwn(this.config, 'recordsField')) {
            const recordsPath = this.config.recordsField.replace(/^json:/, '') 
            recordsArray = JSONPath({path: recordsPath, json: JSON.parse(recordsText)})[0]
            if(!Array.isArray(recordsArray)) {
                recordsArray = [recordsArray]
            }
            if(this.config.wrappers) {
                for(var i = 0; i < this.config.wrappers.length; i++) {
                    var wrapper = this.config.wrappers[i]
                    const wrapperPath = wrapper.replace(/^json:/, '')  
                    recordsArray = recordsArray.map((rec) => { 
                        const wrappedRecs = JSONPath({options:{wrap:false},path:wrapperPath,json:rec})
                        return (wrappedRecs) ? wrappedRecs[0] : []
                    })        
                }
            }
            recordsText = recordsArray.join("\n")
        }
        if(recordsText == "") {
            return {numberOfRecords: 0, records: []}
        }
        if(this.config.resultFormat == 'json') {
            return {numberOfRecords: totalRecords, records: recordsArray}
        } else { //xml            
            recordsText = recordsText.replaceAll(/<\?xml[^>]*\?>/gs,"")
            recordsText = `<collection>${recordsText}</collection>`
            const responseXML = parser.parseFromString(recordsText, "text/xml");
                
            var records
            if(this.config.namespaces) {
                const selectWithNs = xpath.useNamespaces(this.config.namespaces)        
                records = selectWithNs('//marc:record', responseXML)
            } else {
                records = xpath.select('//record', responseXML)
            }
            records = records.map(record => record.toString().replaceAll(/<datafield ([^>]*) (tag="...")/g,'<datafield $2 $1'))

            return {numberOfRecords: totalRecords, records: records}
        }
    }    
}