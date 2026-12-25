import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
export function localDb(path=":memory:"){
 const db=new DatabaseSync(path);
 db.exec(readFileSync(new URL("../drizzle/0000_initial.sql",import.meta.url),"utf8").replaceAll("CREATE TABLE ","CREATE TABLE IF NOT EXISTS ").replaceAll("CREATE INDEX ","CREATE INDEX IF NOT EXISTS "));
 return {
   close:()=>db.close(),
   prepare(sql){return {bind(...values){return {async first(){return db.prepare(sql).get(...values)||null},async all(){return {results:db.prepare(sql).all(...values)}},async run(){return {meta:{changes:Number(db.prepare(sql).run(...values).changes)}}}}}}}
 };
}
